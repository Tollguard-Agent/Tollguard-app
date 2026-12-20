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
 const r=await checked(env,preview)('tg_identity',{capability:role})
 if(r.capability!==role||r.operatorId!==env.OPERATOR||r.merchantId!==env.MERCHANT||r.writes!==preview)
  throw Error('IDENTITY_MISMATCH')
 return r
}
export function privateWorker(role,process){
 return {async fetch(req,env){
  try{
   const preview=!!process
   if(req.url==='https://internal/ready'&&req.method==='GET')
    return Response.json(await identity(env,role,preview))
   if(preview&&req.url==='https://internal/run'&&req.method==='POST')
    return Response.json(await process(checked(env,true),env,await req.json()))
   return new Response(null,{status:403})
  }catch{return new Response(null,{status:503})}
 }}
}
export function gateway(process){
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
      if(r.operatorId!==env.OPERATOR||r.merchantId!==env.MERCHANT||r.capability!==role||r.writes!==preview)throw Error()
      return role
     })])
    return reply(200,{...state,services:[api.capability,...services],writes:api.writes})
   }
   const prefix='/internal/v1/'+env.OPERATOR+'/'+env.MERCHANT+'/'
   if(!url.pathname.startsWith(prefix)||url.search)return reply(404,{error:'NOT_FOUND'})
   if(req.method==='GET'&&url.pathname===prefix+'policy'){
    await identity(env,'api',preview)
    return reply(200,{...state,resource:'m09-standard',origin:'https://merchant.example',mode:'standard',sponsorship:'managed',
     amountSats:'125',maxFeeMicroStx:'10000',depth:2,payee:env.PAYEE,sponsor:env.WALLET})
   }
   if(!preview)return reply(503,{error:'BROADCAST_DISABLED'})
   return await process(req,env,ctx,url.pathname.slice(prefix.length),checked(env,true),reply)
  }catch(e){
   const code=e.message
   if(['PAYMENT_REPLAY','PROOF_REPLAY','PURCHASE_CONFLICT','PAYMENT_IN_PROGRESS','NONCE_REPLAY'].includes(code))return reply(409,{error:code})
   if(['INVALID_PAYMENT','INVALID_PROOF','INVALID_KEY','INVALID_REQUEST','INVALID_ORIGIN'].includes(code))return reply(400,{error:code})
   return reply(503,{error:'DEPENDENCY_UNAVAILABLE'})
  }
 }}
}
