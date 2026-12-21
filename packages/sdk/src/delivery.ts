import { paymentHeaders } from './index.js'

// Forward only a valid throttle delay. Backend headers may contain credentials.
export function responseHeaders(response:Response) {
  const headers:Record<string,string>=paymentHeaders()
  const delay=response.headers.get('retry-after')
  if (response.status===429 && delay &&
      (/^\d{1,10}$/.test(delay) || new Date(delay).toUTCString()===delay && delay.endsWith(' GMT')))
    headers['Retry-After']=delay
  return headers
}

// Server-side only. The backend supplies the canonical URL and trusted facilitator origin.
export async function deliverPayment(input:{
  transport?:typeof fetch
  mode?:'standard'|'strict'
  base:string,credential:string,payId:string,url:string,proof:Record<string,string>,resourceHash?:string,waitMs?:number
},handler:()=>Promise<Response>) {
  const {base,credential,payId,url,proof,transport=fetch}=input
  const endpoint=new URL(base)
  if ((endpoint.protocol!=='https:' && !(endpoint.protocol==='http:' && endpoint.hostname==='127.0.0.1')) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      !/^\/internal\/v1\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(endpoint.pathname) ||
      !/^[a-f0-9]{64}$/.test(payId) || !/^[a-f0-9]{64}$/.test(credential)) throw Error('INVALID_BACKEND')
  const headers={'content-type':'application/json',authorization:'Bearer '+credential}
  const forwarded=Object.fromEntries(Object.entries(proof).filter(([k])=>
    k.startsWith('tollguard-') || ['payment-signature','signature','signature-input'].includes(k)))
  const path='/payments/'+payId
  const pay=proof['tollguard-operation']==='pay'
  const waitMs=pay?input.waitMs:undefined
  const grant=await transport(base+'/buyer'+path+(pay?'':'/delivery'),{method:'POST',redirect:'error',
    headers:{...forwarded,...headers},body:JSON.stringify({url,resourceHash:input.resourceHash,waitMs,mode:input.mode??'standard'}),
    signal:AbortSignal.timeout(5000+(waitMs??0))})
  if (grant.status===202 && pay) {
    const pending=await grant.json()
    if (pending.payId!==payId) throw Error('INVALID_CONTINUATION')
    return Response.json(pending,{status:202,headers:{...paymentHeaders(),Location:'/v1'+path,'Retry-After':'2'}})
  }
  if (grant.status!==200) return new Response(grant.body,{status:grant.status,
    headers:{...responseHeaders(grant),'content-type':'application/json'}})
  const {token,receipt}=await grant.json()
  if (!/^[a-f0-9]{64}$/.test(token) || receipt?.success!==true) throw Error('INVALID_RESERVATION')
  const finish=async (outcome:string)=>{
    const ack=await transport(base+path+'/finish',{method:'POST',redirect:'error',headers,
      body:JSON.stringify({token,outcome}),signal:AbortSignal.timeout(5000)})
    if (!ack.ok) throw Error('DELIVERY_UNCERTAIN')
  }
  let response:Response
  try {
    const resource=await handler()
    if (resource.status!==200) throw Error('RESOURCE_FAILED')
    const h=new Headers(resource.headers)
    for (const [name,value] of Object.entries(paymentHeaders(h.get('vary')??''))) h.set(name,value)
    h.set('payment-response',Buffer.from(JSON.stringify(receipt)).toString('base64'))
    response=new Response(await resource.arrayBuffer(),{headers:h})
  } catch {
    await finish('uncertain')
    throw Error('DELIVERY_UNCERTAIN')
  }
  await finish('served')
  return response
}
