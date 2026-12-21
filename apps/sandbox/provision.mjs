// Create an unprivileged, per-stage principal. Only an explicit migration can bind it.
import {randomBytes,hash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import policy from '../../infra/sandbox/public.json' with {type:'json'}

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
if(!existsSync(dir)){
 mkdirSync(dir,{mode:0o700})
 const credential=id()
 save('merchant',{CREDENTIAL:credential,IP_KEY:id()})
 save('api',{SANDBOX_CONFIG:JSON.stringify({BACKEND,PUBLISHABLE_KEY,SERVICE_EMAIL:'tg-'+id().slice(0,32)+'@example.invalid',
  SERVICE_PASSWORD:id()+'Aa!2',AUTH_HASH:hash('sha256',credential),OPERATOR:policy.operatorId,MERCHANT:policy.merchantId})})
}
const cfg=JSON.parse(load('api').SANDBOX_CONFIG)
assert.equal(cfg.BACKEND,BACKEND)
assert.equal(cfg.AUTH_HASH,hash('sha256',load('merchant').CREDENTIAL))
const request=op=>fetch(BACKEND+'/auth/'+op+'/email',{headers,method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
 body:JSON.stringify({email:cfg.SERVICE_EMAIL,password:cfg.SERVICE_PASSWORD,...(op==='sign-up'?{name:'Tollguard sandbox '+stage}:{})})})
if(!existsSync(dir+'/binding.json')){
 const r=await request('sign-up')
 if(!r.ok) console.log('registration status',r.status,(await r.json().catch(()=>({}))).code)
}
const r=await request('sign-in')
assert.ok(r.ok,'LOGIN_FAILED '+r.status)
const {user}=await r.json()
assert.equal(user.email,cfg.SERVICE_EMAIL)
assert.ok(user.id)
const binding={principal:hash('sha256',user.id),grant:cfg.AUTH_HASH}
if(existsSync(dir+'/binding.json'))assert.deepEqual(load('binding'),binding)
else save('binding',binding)
console.log(stage,'principal verified')
