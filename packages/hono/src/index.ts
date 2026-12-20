import type { Context,MiddlewareHandler } from 'hono'
import { paymentHeaders,paymentEndpoint,type Backend,type PaymentRoute } from '@tollguard-stacks/sdk'

export type { Backend, PaymentRoute } from '@tollguard-stacks/sdk'

// Apply after the handler to preserve other Vary dimensions.
export const paymentCache: MiddlewareHandler = async (c, next) => {
  await next()
  const headers = paymentHeaders(c.res.headers.get('Vary') ?? '')
  for (const [name, value] of Object.entries(headers)) c.header(name, value)
}


type Resource=(c:Context)=>Response|Promise<Response>
function endpoint(config:Backend,route?:PaymentRoute,handler?:Resource):MiddlewareHandler {
  const run=paymentEndpoint(config,route)
  return async c=>{
    const req=c.req.raw
    const path=req.url.slice(new URL(req.url).origin.length)
    const response=await run({method:req.method,path,headers:req.headers,body:req.body!==null},
      handler?async()=>handler(c):undefined)
    // Hono merges previously set headers over the returned Response.
    const prior=c.res.headers
    const vary=[prior.get('vary'),response.headers.get('vary')].filter(Boolean).join(',')
    for (const name of ['cache-control','vary','payment-response','payment-required','content-length'])
      prior.delete(name)
    const headers=new Headers(response.headers)
    for (const [k,v] of Object.entries(paymentHeaders(vary))) headers.set(k,v)
    return new Response(response.body,{status:response.status,headers})
  }
}
export const protect=(route:PaymentRoute,handler:Resource):MiddlewareHandler=>endpoint(route,route,handler)
export const paymentStatus=(backend:Backend):MiddlewareHandler=>endpoint(backend)
