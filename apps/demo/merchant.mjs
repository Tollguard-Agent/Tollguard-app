import {paymentEndpoint} from '../../packages/sdk/dist/merchant.js'
import {demo} from '../worker/cloudflare/pilot.mjs'
import {page} from './page.mjs'

export default {async fetch(request,env){
 const {origin,pathname:path,search}=new URL(request.url)
 const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}
 if(origin!==demo.origin||search)return new Response(null,{status:404,headers})
 if(request.method!=='GET')return new Response(null,{status:405,headers:{...headers,Allow:'GET'}})
 if(path==='/')return new Response(page,{headers:{...headers,'content-type':'text/html; charset=utf-8',
  'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}})
 const paid=path==='/agent-pass'
 if(!paid&&!/^\/v1\/payments\/[a-f0-9]{64}$/.test(path))return new Response(null,{status:404,headers})
 const config={origin,base:'https://api.tollguard.dev/internal/v1/'+env.OPERATOR+'/'+env.MERCHANT,credential:env.CREDENTIAL,
  transport:(url,init)=>env.API.fetch(url,{...init,redirect:'manual'})}
 const endpoint=paymentEndpoint(config,paid?{...config,path,resource:demo.resource,version:1,amountSats:125n,waitMs:8000}:undefined)
 return endpoint({method:'GET',path,headers:request.headers,body:request.body!==null},paid?async()=>Response.json({
  product:demo.resource,network:'stacks:2147483648',passId:crypto.randomUUID(),issuedAt:new Date().toISOString(),
  purpose:'Tollguard testnet demo only'
 }):undefined)
}}
