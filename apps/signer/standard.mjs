// Single Standard rehearsal. Never call sign(), start a worker or send transaction bytes.
import { execFileSync, fork } from 'node:child_process'
import { generateKeyPairSync, hash, randomBytes, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { AuthType, PostConditionMode, privateKeyToPublic } from '@stacks/transactions'
import { commitment, deliveryHash, testnet, unsignedPayment } from '@tollguard-stacks/protocol'
import { preflight, remoteAuthority, testnetNode } from '@tollguard/sponsorship'
import { localDatabase, repository } from '../../packages/storage/dist/index.js'
import { openAuthority, signerServer } from './dist/index.js'
import { root, inspect, check, create, read, write } from './m09.mjs'

export const byos=process.argv[3]==='--byos'
export const mode=byos?'byos':'managed'
const home=join(root,'m09'), dir=join(home,byos?'standard-byos':'standard')
const owner=byos?join(root,'byos-owner','m09'):dir
const signerPath=name=>join(owner,name)
const ownerScript='apps/signer/byos-owner.mjs'
export async function startOwner(...args) {
  const child=fork(ownerScript,args,{execArgv:['--use-system-ca'],env:{PATH:process.env.PATH},silent:true})
  const ready=new Promise((resolve,reject)=>{
    child.once('message',msg=>msg==='ready'?resolve():reject(Error('BYOS_FAILED')))
    child.once('error',reject)
    child.once('exit',()=>reject(Error('BYOS_EXITED')))
  })
  await ready
  return ()=>{if (child.connected) child.disconnect()}
}
const path=name=>join(dir,name)
const get=name=>read(dir,name)
const id=()=>randomBytes(32).toString('hex')
const base='https://api.testnet.hiro.so'
const origin='https://merchant.example', resource=byos?'m09-standard-byos':'m09-standard'
const requestHash=hash('sha256','GET\n'+origin+'/'+resource)
const cap='10000', sats='125'
function requireOk(ok,code) { if (!ok) throw Error(code) }

function config({operatorId,merchantId,addresses}) {
  const policy={operatorId,mode,merchants:{[merchantId]:[addresses.payee]},writers:[],maxFee:cap,daily:cap}
  const signer={host:'127.0.0.1',port:byos?19444:19443,node:base,policy,journal:signerPath('journal.sqlite'),
    walletKeyFile:join(byos?owner:home,mode+'.key'),journalKeyFile:join(byos?owner:home,mode+'-journal.key'),
    clientCA:signerPath('client.pem'),cert:signerPath('server.pem'),key:signerPath('server.key'),
    clientFingerprint:new X509Certificate(get('client.pem')).fingerprint256}
  const worker={node:base,routes:[{operatorId,mode,sponsor:addresses[mode],
    endpoint:'https://127.0.0.1:'+signer.port,ca:path('server.pem'),cert:path('client.pem'),key:path('client.key')}]}
  return {signer,worker}
}

function admin(input) {
  return execFileSync('docker',['compose','exec','-T','postgres','psql','-XAtq','-U','postgres',
    '-d','tollguard_test','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
}

// All interpolated values are validated IDs, testnet addresses, hashes or constants.
function database(plan,setup,credential=get('merchant.key')) {
  const {operatorId:o,merchantId:m,addresses:{[mode]:s,payee:p},delegations:{[mode]:d}}=plan
  const actor=hash('sha256',credential)
  requireOk(/^[0-9a-f]{64}$/.test(d) && typeof d==='string','INVALID_DELEGATION')
  if (setup) admin(`BEGIN;
    INSERT INTO access_grants VALUES ('${actor}','${o}','${m}','platform',true,true,now()+interval '1 day',null);
    INSERT INTO resource_policies VALUES ('${o}','${m}','${resource}',1,'${requestHash}',
      '${p}','${s}','${mode}',${sats},2,true,'${origin}',NULL);
    INSERT INTO sponsor_routes VALUES ('${o}','${m}','${actor}','${s}','${mode}','${d}',${cap},false);
    INSERT INTO sponsor_limits VALUES ('wallet','${s}',${cap}),${byos?'':`('merchant','${o}:${m}',${cap}),`}
      ('delegation','${o}:${d}',${cap});
    COMMIT;`)
  const ok=admin(`SELECT EXISTS (SELECT FROM sponsor_routes WHERE operator_id='${o}' AND merchant_id='${m}'
      AND sponsor='${s}' AND credential_hash='${actor}' AND mode='${mode}' AND delegation_id='${d}'
      AND max_fee=${cap} AND NOT enabled)
    AND NOT EXISTS (SELECT FROM sponsor_routes WHERE sponsor='${s}' AND enabled)
    AND (SELECT count(*) FROM sponsor_limits WHERE daily=${cap} AND (kind,subject) IN
      (('wallet','${s}'),('merchant','${o}:${m}'),('delegation','${o}:${d}')))=3;`)
  requireOk(ok==='t','ROUTE_OR_BUDGET_MISMATCH')
}

function authority(signer,chain,setup) {
  return openAuthority({file:signer.journal,create:setup,chain,
    policy:{...signer.policy,maxFee:BigInt(cap),daily:BigInt(cap)},
    key:Buffer.from(read(home,'managed-journal.key'),'hex'),privateKey:read(home,'managed.key')})
}

function setup(plan,chain) {
  if (byos) {
    check(owner,true)
    requireOk(plan.addresses.byos && JSON.parse(read(owner,'plan.json')).addresses.byos===plan.addresses.byos,'BYOS_MISMATCH')
  }
  create(dir)
  for (const role of ['server','client']) {
    const tlsPath=role==='server'?signerPath:path
    execFileSync('openssl',['req','-x509','-newkey','rsa:3072','-nodes','-subj','/CN=m09-'+role,
      '-days','30','-addext','subjectAltName=IP:127.0.0.1','-addext','extendedKeyUsage='+role+'Auth',
      '-keyout',tlsPath(role+'.key'),'-out',tlsPath(role+'.pem')],{stdio:'ignore'})
  }
  if (byos) {
    write(owner,'client.pem',get('client.pem'))
    write(dir,'server.pem',read(owner,'server.pem'))
  }
  write(dir,'merchant.key',id())
  const files=config(plan)
  for (const [name,value] of Object.entries(files)) write(name==='signer'?owner:dir,name+'.json',JSON.stringify(value,null,2))
  if (byos) execFileSync(process.execPath,[ownerScript,'init',plan.addresses.byos],{stdio:'ignore'})
  else authority(files.signer,chain,true).close()
  database(plan,true)
}

async function issue({operatorId,merchantId,addresses}) {
  const db=localDatabase(read(root,'pg-app'))
  try {
    const {publicKey}=generateKeyPairSync('ed25519')
    const key=publicKey.export({format:'jwk'}).x
    const {terms,commitment:digest}=await repository(db).issue(
      {operatorId,merchantId,credential:get('merchant.key')},
      {resource,payer:addresses.payer,requestHash,purchaseId:id(),deliveryHash:deliveryHash(key)})
    requireOk(terms.amount===sats && terms.mode==='standard' && terms.sponsorship===mode &&
      terms.payee===addresses.payee && terms.sponsor===addresses[mode] && terms.payer===addresses.payer &&
      terms.depth===2 && terms.requestHash===requestHash && terms.resourceHash===hash('sha256',resource+':1') &&
      commitment(terms)===digest,'OFFER_MISMATCH')
    return terms
  } finally { await db.end() }
}

export function validateFunds(payer,sponsor,fee) {
  requireOk(!payer.busy && !sponsor.busy,'NONCE_CONFLICT')
  requireOk(payer.available>=BigInt(sats),'PAYER_INSUFFICIENT_SBTC')
  requireOk(fee>0n && fee<=BigInt(cap),'FEE_OUT_OF_RANGE')
  requireOk(sponsor.available>=fee,'SPONSOR_INSUFFICIENT_STX')
}

async function rehearse(plan,chain) {
  check(dir,true)
  const {signer,worker}=config(plan)
  for (const [name,value] of Object.entries({signer,worker}))
    requireOk(isDeepStrictEqual(value,JSON.parse(read(name==='signer'?owner:dir,name+'.json'))),'CONFIG_MISMATCH')
  database(plan,false)
  if (!byos) {
    check(signer.journal)
    const journal=new DatabaseSync(signer.journal,{readOnly:true})
    try { requireOk(!journal.prepare('SELECT 1 FROM orders LIMIT 1').get(),'JOURNAL_ALREADY_USED') }
    finally { journal.close() }
  }
  const q=await issue(plan)
  const [payer,sponsor]=await Promise.all([chain.payer(q.payer),chain.sponsor(q.sponsor)])
  const tx=await unsignedPayment(q,privateKeyToPublic(read(home,'payer.key')),payer.nonce)
  requireOk(tx.chainId===testnet.chainId && tx.auth.authType===AuthType.Sponsored &&
    tx.postConditionMode===PostConditionMode.Deny && tx.postConditions.values.length===1,'INVALID_TX')
  const fee=await preflight(chain,q,tx.serialize(),payer.nonce)
  validateFunds(payer,sponsor,fee)
  let close
  if (byos) close=await startOwner('check',plan.addresses.byos)
  else {
    const serverTLS={cert:get('server.pem'),key:get('server.key'),ca:get('client.pem')}
    const auth=authority(signer,chain,false)
    // Expose lookup only during the rehearsal, even to an authenticated caller.
    const disabled=async()=>{throw Error('DISABLED')}
    const server=signerServer({lookup:auth.lookup,sign:disabled,reconcile:disabled},serverTLS,signer.clientFingerprint)
    close=()=>{server.close(); auth.close()}
    server.listen(signer.port,signer.host)
    await once(server,'listening')
  }
  try {
    const client=remoteAuthority(worker.routes[0].endpoint,{cert:get('client.pem'),key:get('client.key'),ca:get('server.pem')})
    const decision=await client.lookup({id:id(),terms:q,origin:tx.serialize(),fee:String(fee)})
    requireOk(decision.state==='unknown','UNEXPECTED_ORDER')
    requireOk(q.issued<=Date.now()/1000+5 && q.expires>Date.now()/1000,'QUOTE_EXPIRED')
  } finally { close() }
  return {utc:new Date().toISOString(),network:'testnet',mode:q.mode,sponsorship:q.sponsorship,
    amountSats:sats,availableSats:String(payer.available),availableMicroSTX:String(sponsor.available),
    payerNonce:String(payer.nonce),sponsorNonce:String(sponsor.nonce),estimatedMicroSTX:String(fee),
    maxMicroSTX:cap,depth:q.depth,mtlsLookup:true,routeEnabled:false,signed:false,broadcast:false}
}

export {owner,config,admin,database,authority,base,origin,resource,dir,home,get,cap,sats}

if (import.meta.main) {
  process.umask(0o077)
  try {
    const cmd=process.argv[2]
    requireOk(['setup','check'].includes(cmd) && process.argv.length===(byos?4:3),'INVALID_COMMAND')
    requireOk(process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST!=='yes','BROADCAST_MUST_BE_OFF')
    const plan=inspect(root)
    const chain=testnetNode(base,false)
    if (cmd==='setup') setup(plan,chain)
    else {
      execFileSync(process.execPath,['packages/protocol/test/testnet.mjs'],{stdio:'inherit'})
      console.log(JSON.stringify(await rehearse(plan,chain)))
    }
  } catch (e) {
    console.error(e.code==='EEXIST'?'SETUP_ALREADY_EXISTS':/^[A-Z_]+$/.test(e.message)?e.message:'STANDARD_CHECK_FAILED')
    process.exitCode=1
  }
}
