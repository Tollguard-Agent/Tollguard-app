// Create an unprivileged, per-stage principal. Only an explicit migration can bind it.
import {randomBytes,hash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import policy from '../../infra/sandbox/cloud.json' with {type:'json'}

process.umask(0o077)
const stage=process.argv[2]
assert.ok(['preview','production'].includes(stage))
const dir='.secrets/sandbox-'+stage
const {BACKEND,PUBLISHABLE_KEY}=JSON.parse(readFileSync('.secrets/edge-'+stage+'/api.json'))
assert.ok(stage==='production'?BACKEND==='https://tollguard-api.backend.amplify.app':/^https:\/\/[a-z0-9-]+--tollguard-api\.backend\.amplify\.app$/.test(BACKEND))
const id=()=>randomBytes(32).toString('hex')
const save=(name,v)=>writeFileSync(dir+'/'+name+'.json',JSON.stringify(v),{flag:'wx',mode:0o600})
const load=name=>JSON.parse(readFileSync(dir+'/'+name+'.json'))
const headers={apikey:PUBLISHABLE_KEY,'content-type':'application/json',origin:BACKEND.replace('.backend.amplify.app','.amplify.app')}
const role=process.argv[3]
assert.ok(['observer','sponsor'].includes(role))
if(!existsSync(dir+'/live.json')){
 const api=JSON.parse(load('api').SANDBOX_CONFIG)
 save('live',{SANDBOX_CONFIG:JSON.stringify({...api,VAULT:id(),PAYEE:policy.payee,WALLET:policy.sponsor})})
}
const api=JSON.parse(load('live').SANDBOX_CONFIG)
if(!existsSync(dir+'/'+role+'.json'))save(role,{BACKEND,PUBLISHABLE_KEY,SERVICE_EMAIL:'tg-'+id().slice(0,32)+'@example.invalid',
 SERVICE_PASSWORD:id()+'Aa!2',OPERATOR:policy.operatorId,MERCHANT:policy.merchantId,...(role==='sponsor'?{VAULT:api.VAULT}:{})})
const cfg=load(role)
assert.equal(cfg.BACKEND,BACKEND)
const request=op=>fetch(BACKEND+'/auth/'+op+'/email',{headers,method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
 body:JSON.stringify({email:cfg.SERVICE_EMAIL,password:cfg.SERVICE_PASSWORD,...(op==='sign-up'?{name:'Tollguard sandbox '+stage}:{})})})
if(!existsSync(dir+'/'+role+'-binding.json')){
 const r=await request('sign-up')
 if(!r.ok) console.log('registration status',r.status,(await r.json().catch(()=>({}))).code)
}
const r=await request('sign-in')
assert.ok(r.ok,'LOGIN_FAILED '+r.status)
const {user}=await r.json()
assert.equal(user.email,cfg.SERVICE_EMAIL)
assert.ok(user.id)
const binding={principal:hash('sha256',user.id),grant:api.AUTH_HASH}
if(existsSync(dir+'/'+role+'-binding.json'))assert.deepEqual(load(role+'-binding'),binding)
else save(role+'-binding',binding)
console.log(stage,'principal verified')
