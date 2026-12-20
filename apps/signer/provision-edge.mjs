// Local operator utility. Run from the repo root. No credentials on argv or stdout.
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import {hash,randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {randomPrivateKey,getAddressFromPrivateKey} from '@stacks/transactions'
import {session} from '../worker/cloudflare/session.mjs'
process.umask(0o077)
const stage=process.argv[2],preview=stage==='preview'
assert.ok(preview||stage==='production')
const root='.secrets/edge-'+stage+'/'
fs.mkdirSync(root,{recursive:true,mode:0o700})
const aws=(params,input)=>execFileSync('aws',['amplifygen3',...params,'--profile','tollguard-dev','--region','us-east-2','--output','json'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:60000})
const branch=JSON.parse(aws(['branch','get','--name',preview?'infra-amplify-testnet':'production','--app','tollguard-api','--env',stage,'--query','BranchArn']))
assert.ok(branch.includes(':us-east-2:')&&branch.includes('/tollguard-api/environment/'+stage+'/branch/'))
const run=(params,input)=>aws([...params,'--branch-arn',branch],input)
const {BackendUrl:BACKEND,PublishableKey:PUBLISHABLE_KEY}=JSON.parse(run(['backend','info']))
assert.equal(preview?/^https:\/\/[a-z0-9-]+--tollguard-api\.backend\.amplify\.app$/.test(BACKEND):BACKEND==='https://tollguard-api.backend.amplify.app',true)
const id=()=>randomBytes(32).toString('hex')
function saved(name,create){
 const path=root+name+'.json'
 if(!fs.existsSync(path))fs.writeFileSync(path,JSON.stringify(create()),{flag:'wx',mode:0o600})
 return JSON.parse(fs.readFileSync(path))
}
const cfg=saved('merchant',()=>{
 if(preview){
  const key=randomPrivateKey()
  return {operatorId:id(),merchantId:id(),payee:getAddressFromPrivateKey(randomPrivateKey(),'testnet'),sponsor:getAddressFromPrivateKey(key,'testnet'),credential:id(),delegation:id(),key,vault:id()}
 }
 const p=JSON.parse(fs.readFileSync('.secrets/m09/plan.json'))
 return {operatorId:p.operatorId,merchantId:p.merchantId,payee:p.addresses.payee,sponsor:p.addresses.managed,delegation:p.delegations.managed,credential:id()}
})
const {operatorId:o,merchantId:m,payee,sponsor,credential,delegation:d}=cfg
for(const k of [o,m,d,credential])assert.match(k,/^[a-f0-9]{64}$/)
for(const k of [payee,sponsor])assert.match(k,/^S[TN][A-Z0-9]{20,40}$/)
const digest=hash('sha256',credential),request=hash('sha256','GET\nhttps://merchant.example/m09-standard')
const roles=['api','sponsor','observer',...preview?[]:['recovery']]
let sql=`BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog;
INSERT INTO access_grants(credential_hash,operator_id,merchant_id,actor,can_read,can_issue,valid_until,revoked_at) VALUES('${digest}','${o}','${m}','merchant',true,${preview},now()+interval '30 days',NULL);
INSERT INTO sponsor_limits VALUES ('merchant','${o}:${m}',10000),('delegation','${o}:${d}',10000),('wallet','${sponsor}',10000);
INSERT INTO resource_policies VALUES('${o}','${m}','m09-standard',1,'${request}','${payee}','${sponsor}','managed',125,2,true);
INSERT INTO sponsor_routes VALUES('${o}','${m}','${digest}','${sponsor}','managed','${d}',10000,${preview});`
for(const role of roles){
 const env=saved(role,()=>({BACKEND,PUBLISHABLE_KEY,SERVICE_EMAIL:'tg-'+id().slice(0,16)+'-'+role+'@example.invalid',SERVICE_PASSWORD:id()+'Aa!2',OPERATOR:o,MERCHANT:m,
 ...(role==='api'?{AUTH_HASH:digest,PAYEE:payee,WALLET:sponsor}:{}),
 ...(preview&&role!=='observer'?{VAULT:cfg.vault}:{}),...(preview&&role==='sponsor'?{FIXTURE_KEY:cfg.key}:{})}))
 assert.equal(env.BACKEND,BACKEND)
 const email=env.SERVICE_EMAIL
 assert.match(email,/^tg-[a-f0-9]{16}-[a-z]+@example\.invalid$/)
 if(!fs.existsSync(root+role+'.created')){
  run(['backend','user','create','--email',email,'--email-verified','--name','Tollguard '+stage+' '+role],env.SERVICE_PASSWORD+'\n')
  fs.writeFileSync(root+role+'.created','')
 }
 const assign=`INSERT INTO workloads(subject,capability,operator_id,merchant_id,credential_hash,expires_at,writes_enabled)
 VALUES((SELECT id FROM auth."user" WHERE email='${email}'),'${role}','${o}','${m}','${digest}',now()+interval '30 days',${preview});`
 if(role==='recovery'&&fs.existsSync(root+'seeded')&&!fs.existsSync(root+'recovery.granted')){
  run(['db','query',startRecovery(assign),'--psql','psql'])
  fs.writeFileSync(root+'recovery.granted','')
 }
 sql+=assign
}
function startRecovery(assign){
 return 'BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog;'+assign.slice(0,-1)+' ON CONFLICT DO NOTHING;COMMIT;'
}
if(!fs.existsSync(root+'seeded')){
 run(['db','query',sql+'COMMIT;','--psql','psql'])
 fs.writeFileSync(root+'seeded','')
}
for(const capability of roles){
 const rpc=session(saved(capability))
 const r=await rpc('tg_identity',{capability})
 assert.ok(r.operatorId===o&&r.merchantId===m&&r.writes===preview)
 await assert.rejects(rpc('tg_identity',{capability:capability==='api'?'sponsor':'api'}),/ACCESS_DENIED/)
 if(!preview)await assert.rejects(rpc('tg_issue',{}),/ACCESS_DENIED/)
 console.log(stage,capability,'verified, writes:',r.writes)
}
