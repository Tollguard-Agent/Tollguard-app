import { hash } from 'node:crypto'
import { headerSize, paymentOption, testnet } from '@tollguard-stacks/protocol'
import { deliverPayment, responseHeaders } from './delivery.js'
import { paymentHeaders } from './index.js'

export type Backend = { base:string, credential:string, origin:string, transport?:typeof fetch }
export type PaymentRoute = Backend & {
  mode?:'standard'|'strict'
  path:string, resource:string, version:number, amountSats:bigint, waitMs?:number
}
type Incoming = {method:string,path:string,headers:Headers,body:boolean}
const id=/^[a-f0-9]{64}$/
const error=(status:number,error:string)=>Response.json({error},{status,headers:paymentHeaders()})

export function paymentEndpoint(config:Backend,route?:PaymentRoute) {
  const {base,credential,origin,transport=fetch}=config
  const mode=route?.mode??'standard'
  if (!['standard','strict'].includes(mode)) throw Error('INVALID_MODE')
  const profile='tollguard-stacks-'+mode+'-v1'
  const endpoint=new URL(base)
  if (endpoint.href!==base || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.protocol!=='https:' && !(endpoint.protocol==='http:' && endpoint.hostname==='127.0.0.1')) ||
      !/^\/internal\/v1\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(endpoint.pathname) || !id.test(credential) ||
      !origin.startsWith('https://') || new URL(origin).origin!==origin) throw Error('INVALID_BACKEND')
  const waitMs=route?.waitMs??1500
  if (route && (!/^\/[a-zA-Z0-9/_-]+$/.test(route.path) || route.path.includes('//') ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(route.resource) || !Number.isSafeInteger(route.version) ||
      route.version<1 || typeof route.amountSats!=='bigint' || route.amountSats<=0n ||
      !Number.isInteger(waitMs) || waitMs<0 || waitMs>8000)) throw Error('INVALID_ROUTE')
  const resourceHash=route && hash('sha256',route.resource+':'+route.version)
  return async (req:Incoming,handler?:()=>Promise<Response>):Promise<Response>=>{
    if (req.method!=='GET') return error(405,'GET_REQUIRED')
    const h=req.headers
    if (req.body || h.has('transfer-encoding') || (h.has('content-length') && h.get('content-length')!=='0') ||
        h.has('range') || h.has('x-payment') || (route && req.path!==route.path))
      return error(400,'INVALID_REQUEST')
    const proof=Object.fromEntries([...h].filter(([k])=>k.startsWith('tollguard-') ||
      ['signature','signature-input','payment-signature'].includes(k)))
    const op=proof['tollguard-operation']
    const url=origin+req.path
    try { headerSize(proof) } catch { return error(431,'HEADERS_TOO_LARGE') }
    if (route && !Object.keys(proof).length) return Response.json({
      profile,network:'stacks:2147483648',asset:testnet.token+'::'+testnet.asset,
      amount:String(route.amountSats),merchantId:base.split('/').at(-1),
      instructions:'Use @tollguard-stacks/sdk/buyer to request a signed quote.'},{status:402,headers:paymentHeaders()})
    const headers={...proof,authorization:'Bearer '+credential,'content-type':'application/json'}
    try {
      if (!route) {
        if (op!=='status' || !/^\/v1\/payments\/[a-f0-9]{64}$/.test(req.path)) return error(404,'NOT_FOUND')
        const status=await transport(base+'/buyer'+req.path.slice(3),{headers,redirect:'error',signal:AbortSignal.timeout(5000)})
        return Response.json(await status.json(),{status:status.status,headers:responseHeaders(status)})
      }
      if (op==='quote') {
        const response=await transport(base+'/buyer/offers',{method:'POST',headers,redirect:'error',
          body:JSON.stringify({url,resource:route.resource,mode}),signal:AbortSignal.timeout(5000)})
        if (!response.ok) return Response.json(await response.json(),{status:response.status,headers:responseHeaders(response)})
        const {terms:q,commitment,signature}=await response.json()
        const option=paymentOption(q,signature)
        if (q.mode!==mode || q.resourceHash!==resourceHash || q.amount!==String(route.amountSats) ||
            q.requestHash!==hash('sha256','GET\n'+url) || option.extra.tollguard.Q!==commitment)
          return error(409,'POLICY_MISMATCH')
        const message={x402Version:2,resource:{url},accepts:[option]}
        return Response.json(message,{status:402,headers:{...paymentHeaders(),
          'Payment-Required':Buffer.from(JSON.stringify(message)).toString('base64')}})
      }
      if (!handler || (op!=='pay' && op!=='resume')) return error(400,'INVALID_PROOF')
      let payId=proof['tollguard-resume']
      if (op==='pay') {
        try {
          const msg=JSON.parse(Buffer.from(proof['payment-signature'],'base64').toString())
          if (msg.x402Version!==2 || msg.accepted?.extra?.assetTransferMethod!==profile)
            return error(400,'INVALID_PAYMENT')
          payId=msg.payload.payId
        } catch { return error(400,'INVALID_PAYMENT') }
      }
      if (typeof payId!=='string' || !id.test(payId)) return error(400,'INVALID_PAYMENT')
      return await deliverPayment({base,credential,transport,url,payId,proof,resourceHash,waitMs,mode},handler)
    } catch (e) {
      return error(503,e instanceof Error && e.message==='DELIVERY_UNCERTAIN'?'DELIVERY_UNCERTAIN':'DEPENDENCY_UNAVAILABLE')
    }
  }
}

export type StandardRoute = PaymentRoute & {mode?:'standard'}
export const standardEndpoint=(config:Backend,route?:StandardRoute)=>paymentEndpoint(config,route)
