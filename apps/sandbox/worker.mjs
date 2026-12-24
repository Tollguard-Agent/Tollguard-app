import {createHmac} from 'node:crypto'
import {isIP} from 'node:net'
import {paymentEndpoint,paymentHeaders} from '../../packages/sdk/dist/index.js'
import policy from '../../infra/sandbox/public.json' with {type:'json'}
import {page} from './page.mjs'

const {operatorId,merchantId,origin,path,resource}=policy
const base='https://api.tollguard.dev/internal/v1/'+operatorId+'/'+merchantId
function json(status,body){
 return Response.json(body,{status,headers:{...paymentHeaders(),'Tollguard-Quote-Only':'true',...(status===429?{'Retry-After':'60'}:{})}})
}
// A person opening / in a browser reads a static page. Agents, curl and any request carrying
// payment or Tollguard headers keep the JSON responses below, unchanged.
const browser=headers=>/^\s*text\/html\s*(;|,|$)/i.test(headers.get('accept')??'')&&
 ![...headers.keys()].some(name=>name.startsWith('tollguard-')||name==='payment-signature')
const html=()=>new Response(page,{headers:{...paymentHeaders('Accept'),'Content-Type':'text/html; charset=utf-8',
 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
export default {async fetch(req,env){
 try{
  const url=new URL(req.url)
  const live=env.MODE==='cloud'
  const status=live&&/^\/v1\/payments\/[a-f0-9]{64}$/.test(url.pathname)
  if(url.origin!==origin||url.search||!status&&!['/','/v1/sandbox',path].includes(url.pathname))return json(404,{error:'NOT_FOUND'})
  if(req.method!=='GET'||req.body)return json(405,{error:'GET_REQUIRED'})
  if(url.pathname==='/'&&browser(req.headers))return html()
  const ip=req.headers.get('cf-connecting-ip')
  if(!ip||!isIP(ip)||!env.IP_KEY||!env.CREDENTIAL)throw Error('INVALID_SOURCE')
  const source=createHmac('sha256',env.IP_KEY).update('sandbox-ip/'+ip).digest('hex')
  const transport=(url,init)=>{
   if(!live&&url!==base+'/sandbox'&&url!==base+'/buyer/offers')throw Error('INVALID_TARGET')
   if(!url.startsWith(base+'/'))throw Error('INVALID_TARGET')
   const headers=new Headers(init.headers)
   headers.set('x-sandbox-source',source)
   return env.API.fetch(url,{...init,headers,redirect:'manual'})
  }
  if(live){
   const config={origin,base,credential:env.CREDENTIAL,transport}
   if(!status&&url.pathname!==path){
    const r=await transport(base+'/sandbox',{headers:{authorization:'Bearer '+env.CREDENTIAL}})
    return Response.json(await r.json(),{status:r.status,headers:paymentHeaders()})
   }
   const handle=paymentEndpoint(config,status?undefined:{...config,path,resource,amountSats:125n,version:1,waitMs:8000})
   return handle({method:'GET',path:url.pathname,headers:req.headers,body:false},status?undefined:async()=>Response.json({
    product:resource,network:policy.network,passId:crypto.randomUUID(),issuedAt:new Date().toISOString(),purpose:'Tollguard sandbox testnet'
   }))
  }
  const op=req.headers.get('tollguard-operation')
  if(op&&op!=='quote'||req.headers.has('payment-signature')||req.headers.has('tollguard-resume'))
   return json(503,{error:'SANDBOX_PAUSED'})
  if(url.pathname!==path||!op){
   const res=await transport(base+'/sandbox',{headers:{authorization:'Bearer '+env.CREDENTIAL}})
   const data=await res.json()
   if(!res.ok||url.pathname!==path)return json(res.status,data)
   if(data.quoteOnly!==true||data.accepting!==false)throw Error('INVALID_POLICY')
  }
  const config={origin,base,credential:env.CREDENTIAL,transport}
  const endpoint=paymentEndpoint(config,{...config,path,resource,amountSats:125n,version:1})
  const r=await endpoint({method:'GET',path,headers:req.headers,body:false})
  const headers=new Headers(r.headers)
  headers.set('Tollguard-Quote-Only','true')
  if(r.status===429)headers.set('Retry-After','60')
  if(r.status===402&&!op)return json(402,{...await r.json(),quoteOnly:true,accepting:false,
    instructions:'Quote testing only. Set maxSats to 124. Payments are disabled.'})
  return new Response(r.body,{status:r.status,headers})
 }catch{return json(503,{error:'GATEWAY_UNAVAILABLE'})}
}}
