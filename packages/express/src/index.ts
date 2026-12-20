import type { Request,RequestHandler } from 'express'
import { paymentHeader,paymentHeaders,standardEndpoint,type Backend,type StandardRoute } from '@tollguard/sdk'

// Cache policy only. Mount before payment verification on each protected route.
export const paymentCache: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', paymentHeaders()['Cache-Control'])
  res.vary(paymentHeader)
  next()
}


type Resource=(req:Request)=>Response|Promise<Response>
function endpoint(config:Backend,route?:StandardRoute,handler?:Resource):RequestHandler {
  const run=standardEndpoint(config,route)
  return async (req,res)=>{
    const headers=new Headers()
    for (const [k,values] of Object.entries(req.headersDistinct)) {
      for (const value of values??[]) headers.append(k,value)
    }
    const response=await run({method:req.method,path:req.originalUrl,headers,body:false},
      handler?async()=>handler(req):undefined)
    // End directly so conditional requests cannot become a 304 after consuming a grant.
    const body=Buffer.from(await response.arrayBuffer())
    for (const name of ['payment-response','payment-required','content-length']) res.removeHeader(name)
    res.status(response.status)
    for (const [k,v] of response.headers) {
      if (k==='vary') res.vary(v)
      else res.set(k,v)
    }
    res.end(body)
  }
}

export const protect=(route:StandardRoute,handler:Resource):RequestHandler=>endpoint(route,route,handler)
export const paymentStatus=(backend:Backend):RequestHandler=>endpoint(backend)
