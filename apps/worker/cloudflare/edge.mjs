import {hash,timingSafeEqual} from 'node:crypto'
import {database} from './session.mjs'
export function authorized(req,env){
 const match=/^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('authorization'))
 return !!match && /^[0-9a-f]{64}$/.test(env.AUTH_HASH) &&
  timingSafeEqual(Buffer.from(hash('sha256',match[1])),Buffer.from(env.AUTH_HASH))
}
export function checked(env,preview){
 if(preview?!/^https:\/\/[a-z0-9-]+--tollguard-api\.backend\.amplify\.app$/.test(env.BACKEND):
  env.BACKEND!=='https://tollguard-api.backend.amplify.app')throw Error('WRONG_STAGE')
 return database(env)
}
export async function identity(env,role,preview){
 const read=()=>checked(env,preview)('tg_identity',{capability:role})
 // A transient cold login may be retried for this read alone.
 const r=await read().catch(e=>{
  if(!['SERVICE_LOGIN_FAILED','SESSION_UNAVAILABLE','DATABASE_UNAVAILABLE'].includes(e.message))throw e
  return read()
 })
 if(r.capability!==role||r.operatorId!==env.OPERATOR||r.merchantId!==env.MERCHANT||typeof r.writes!=='boolean'||(preview&&!r.writes))
  throw Error('IDENTITY_MISMATCH')
 return r
}
const errors=['PAYER_INSUFFICIENT_SBTC','SPONSOR_INSUFFICIENT_STX','PAYER_NONCE_CONFLICT','SPONSOR_NONCE_CONFLICT','FEE_OUT_OF_RANGE','POLICY_MISMATCH','INVALID_BLOCK','NODE_UNAVAILABLE','INVALID_NETWORK','STALE_TIP','STALE_OBSERVATION','NOT_FOUND']
export function privateWorker(role,process,live){
 return {async fetch(req,env){
  try{
   const preview=!!process
   if(req.url==='https://internal/ready'&&req.method==='GET')
    return Response.json(await identity(env,role,preview))
   if(preview&&req.url==='https://internal/run'&&req.method==='POST')
    return Response.json(await process(checked(env,true),env,await req.json()))
   if(live&&req.method==='POST'&&/^https:\/\/internal\/(tip|preflight|observe)$/.test(req.url)){
    const db=checked(env,false)
    await identity(env,role,false)
    return Response.json(await live(new URL(req.url).pathname.slice(1),env,await req.json(),db))
   }
   return new Response(null,{status:403})
  }catch(e){return Response.json({error:errors.includes(e.message)?e.message:'DEPENDENCY_UNAVAILABLE'},{status:503})}
 }}
}
export function gateway(process,live){
 return {async fetch(req,env,ctx){
  const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store',Vary:'Authorization, Cookie, Payment-Signature, Tollguard-Delivery-Key, Tollguard-Purchase-Id, Tollguard-Resume, Tollguard-Payer, Tollguard-Merchant, Tollguard-Operation'}})
  const preview=!!process
  const state={network:'stacks:2147483648',preview,broadcast:false}
  try{
   const url=new URL(req.url)
   if(req.method==='GET'&&url.pathname==='/health')return reply(200,state)
   if(!authorized(req,env))return reply(401,{error:'UNAUTHORIZED'})
   if(req.method==='GET'&&url.pathname==='/ready'){
    const [api,...services]=await Promise.all([identity(env,'api',preview),
     ...['sponsor','observer'].map(async role=>{
      const res=await env[role.toUpperCase()].fetch('https://internal/ready')
      if(!res.ok)throw Error()
      const r=await res.json()
      if(r.operatorId!==env.OPERATOR||r.merchantId!==env.MERCHANT||r.capability!==role||typeof r.writes!=='boolean'||(preview&&!r.writes))throw Error()
      return {role,writes:r.writes}
     })])
    if(services.some(s=>s.writes!==api.writes))throw Error('INCONSISTENT_GATE')
    return reply(200,{...state,services:[api.capability,...services.map(s=>s.role)],writes:api.writes})
   }
   const prefix='/internal/v1/'+env.OPERATOR+'/'+env.MERCHANT+'/'
   if(!url.pathname.startsWith(prefix)||url.search)return reply(404,{error:'NOT_FOUND'})
   if(req.method==='GET'&&url.pathname===prefix+'policy'){
    await identity(env,'api',preview)
    return reply(200,{...state,resource:'m09-standard',origin:'https://merchant.example',mode:'standard',sponsorship:'managed',
     amountSats:'125',maxFeeMicroStx:'10000',depth:2,payee:env.PAYEE,sponsor:env.WALLET})
   }
   if(!preview&&live&&env.PAYER){
    const path=url.pathname.slice(prefix.length)
    if(path==='preflight'&&req.method==='GET')return reply(200,await live.preflight(env))
    if(env.VAULT&&(await identity(env,'api',false)).writes)
     return await live.handle(req,env,ctx,path,checked(env,false),reply)
   }
   if(!preview)return reply(503,{error:'BROADCAST_DISABLED'})
   return await process(req,env,ctx,url.pathname.slice(prefix.length),checked(env,true),reply)
  }catch(e){
   const code=e.message
   if(errors.includes(code))return reply(code==='NOT_FOUND'?404:code==='PAYER_INSUFFICIENT_SBTC'?422:503,{error:code})
   if(['PAYMENT_REPLAY','PROOF_REPLAY','PURCHASE_CONFLICT','PAYMENT_IN_PROGRESS','NONCE_REPLAY'].includes(code))return reply(409,{error:code})
   if(['INVALID_PAYMENT','INVALID_PROOF','INVALID_KEY','INVALID_REQUEST','INVALID_ORIGIN'].includes(code))return reply(400,{error:code})
   return reply(503,{error:'DEPENDENCY_UNAVAILABLE'})
  }
 }}
}
