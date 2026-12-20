import { hash } from 'node:crypto'
import { deliveryHash } from '@tollguard-stacks/protocol'
import { SponsorError } from '@tollguard/sponsorship'
import { createServer, type IncomingMessage } from 'node:http'
import { repository, StoreError, type Purchase } from '@tollguard/storage'
import { paymentHeaders } from '@tollguard-stacks/sdk'

async function json(req: IncomingMessage) {
  if (req.headers['content-type'] !== 'application/json') throw new StoreError('INVALID_REQUEST')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 4096) throw new StoreError('INVALID_REQUEST')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

async function purchase(req:IncomingMessage):Promise<Purchase> {
  const input=await json(req)
  if (!input || Object.keys(input).sort().join(',') !== 'deliveryHash,payer,purchaseId,requestHash,resource')
    throw new StoreError('INVALID_REQUEST')
  return input
}

// Internal API for authenticated merchant backends. Never expose this credential to a buyer.
export function facilitator(store: ReturnType<typeof repository>) {
  return createServer(async (req,res) => {
    const reply = (code:number, body:unknown) => {
      res.writeHead(code, {...paymentHeaders('Authorization'), 'Content-Type':'application/json'})
      res.end(JSON.stringify(body))
    }
    try {
      if (req.url === '/health' && req.method === 'GET') return reply(200,{service:'tollguard',mode:'postgres'})
      const path = req.url?.match(/^\/internal\/v1\/([a-f0-9]{64})\/([a-f0-9]{64})\/(offers|buyer\/offers|(?:buyer\/)?payments\/([a-f0-9]{64})(?:\/(delivery|finish))?)$/)
      const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)
      if (!token || !path || req.headersDistinct.authorization?.length !== 1) throw new StoreError('NOT_FOUND')
      const scope = {credential:token[1], operatorId:path[1], merchantId:path[2]}
      if (req.method === 'POST' && path[3] === 'offers') {
        const offer = await store.issue(scope, await purchase(req))
        if (offer.terms.expires <= Math.floor(Date.now()/1000)) return reply(410,{error:'QUOTE_EXPIRED'})
        return reply(200,offer)
      }
      if (path[5] && (req.method!=='POST' || path[3].startsWith('buyer/')!==(path[5]==='delivery')))
        throw new StoreError('NOT_FOUND')
      if (path[5]==='finish') {
        const body=await json(req)
        return reply(200,await store.finish(scope,path[4],body?.token,body?.outcome))
      }
      if ((path[4] || (path[3]==='buyer/offers' && req.method==='POST')) && (req.method==='GET' || (req.method==='POST' && path[3].startsWith('buyer/')))) {
        if (!path[3].startsWith('buyer/')) return reply(200,await store.status(scope,path[4]))
        const proof:Record<string,string> = {}
        for (const [name,values] of Object.entries(req.headersDistinct)) {
          if (!name.startsWith('tollguard-') && !['payment-signature','signature','signature-input'].includes(name)) continue
          if (!values || values.length !== 1) throw new StoreError('NOT_FOUND')
          proof[name] = values[0]
        }
        if (req.method==='POST') {
          const data=await json(req)
          if (typeof data?.url!=='string') throw new StoreError('INVALID_REQUEST')
          if (path[3]==='buyer/offers') {
            let key:string
            try { key=deliveryHash(proof['tollguard-delivery-key']) } catch { throw new StoreError('INVALID_PROOF') }
            const offer=await store.issue(scope,{resource:data.resource,requestHash:hash('sha256','GET\n'+data.url),
              purchaseId:proof['tollguard-purchase-id'],payer:proof['tollguard-payer'],deliveryHash:key},
              {url:data.url,proof,mode:data.mode})
            if (offer.terms.expires<=Date.now()/1000) return reply(410,{error:'QUOTE_EXPIRED'})
            return reply(200,offer)
          }
          if (Object.keys(data).some(k=>!['url','resourceHash','waitMs','mode'].includes(k)))
            throw new StoreError('INVALID_REQUEST')
          if (path[5]==='delivery') {
            const grant=await store.reserve(scope,path[4],data.url,proof,data.resourceHash,data.mode)
            return reply(grant.error?409:200,grant)
          }
          const result=await store.admit(scope,path[4],data.url,proof,data.resourceHash,data.waitMs,data.mode)
          if ('token' in result) return reply(200,result)
          res.setHeader('Location','/v1/payments/'+path[4])
          res.setHeader('Retry-After','2')
          return reply(202,result)
        }
        return reply(200,await store.status(scope,path[4],proof))
      }
      return reply(405,{error:'METHOD_NOT_ALLOWED'})
    } catch (error) {
      if (error instanceof SponsorError || error instanceof StoreError) {
        if (error.message==='PAYER_INSUFFICIENT_SBTC') return reply(422,{error:error.message})
        if (error.message==='QUOTE_EXPIRED') return reply(410,{error:error.message})
        if (error.message==='SPONSOR_POLICY') return reply(403,{error:error.message})
        if (error.message.startsWith('SPONSOR_') || error.message==='STRICT_UNAVAILABLE' || error.message==='DEPENDENCY_UNAVAILABLE')
          return reply(503,{error:error.message})
        if (['PAYMENT_REPLAY','PAYER_NONCE_CONFLICT','PAYMENT_IN_PROGRESS','PAYER_NONCE_MISMATCH'].includes(error.message))
          return reply(409,{error:error.message})
        const code = error.message === 'NOT_FOUND' ? 404 : error.message === 'PURCHASE_CONFLICT' ? 409 : 400
        return reply(code,{error:error.message})
      }
      if (error instanceof SyntaxError) return reply(400,{error:'INVALID_REQUEST'})
      return reply(503,{error:'DEPENDENCY_UNAVAILABLE'})
    }
  })
}
