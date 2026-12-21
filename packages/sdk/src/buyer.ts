import { createPrivateKey, createPublicKey, generateKeyPairSync, hash, randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { deserializeTransaction, getAddressFromPublicKey, TransactionSigner } from '@stacks/transactions'
import {
  checkOffer, deliveryHash, paymentOption, signGet, unsignedPayment, verifyPaymentBytes,
  type Operation, type Quote,
} from '@tollguard-stacks/protocol'
import { ConcurrentUpdate, journal, type PurchaseStore, type Purchase, type Snapshot } from './purchases.js'
export { openPurchaseStore, type PurchaseStore } from './purchases.js'

export type { Quote as PaymentTerms } from '@tollguard-stacks/protocol'

// Only expose stable codes. Absence of a txId alone does not prove non-broadcast.
const sponsorshipErrors = new Set([
  'PAYER_DAILY_LIMIT','PAYER_INSUFFICIENT_SBTC','PAYER_NONCE_MISMATCH','SPONSOR_INSUFFICIENT_STX',
  'SPONSOR_UNAVAILABLE','SPONSOR_BUSY','SPONSOR_BUDGET_EXCEEDED','SPONSOR_POLICY','SPONSOR_DENIED',
  'SPONSOR_NONCE_CONFLICT','FEE_CHANGED','FEE_OUT_OF_RANGE','SIGNING_INTERRUPTED',
  'QUOTE_EXPIRED','STRICT_UNAVAILABLE','DEPENDENCY_UNAVAILABLE','SANDBOX_PAUSED','RATE_LIMITED',
])
function failure(s: Record<string,unknown>) {
  if (s.settlement!=='failed' || s.delivery!=='ungranted' || s.incident || s.canResume!==false) return undefined
  if (s.broadcast===false && s.txId!=null) return undefined
  if (typeof s.error==='string' && sponsorshipErrors.has(s.error)) return s.error
  return s.broadcast===false ? 'SPONSOR_DENIED' : undefined
}

export type BuyerWallet = {
  capability: 'sponsored-origin-only'
  publicKey: string
  nextNonce(): Promise<bigint>
  signOrigin(unsigned: Uint8Array, terms: Readonly<Quote>): Promise<Uint8Array>
}
// The application keeps the spending key inside its wallet callback.
export function stacksWallet(options: {
  publicKey: string
  nextNonce(): Promise<bigint>
  authorize(signer: TransactionSigner, terms: Readonly<Quote>): Promise<void>
}): BuyerWallet {
  return {
    capability: 'sponsored-origin-only',
    publicKey: options.publicKey,
    nextNonce: () => options.nextNonce(),
    async signOrigin(bytes, terms) {
      const signer = new TransactionSigner(deserializeTransaction(bytes))
      await options.authorize(signer, terms)
      return signer.transaction.serializeBytes()
    },
  }
}

export type ResourcePolicy = {
  resource: string
  version: number
  payee: string
  sponsors: Partial<Record<Quote['sponsorship'], string>>
  depth: 1 | 2
} & ({mode:'standard'} | {
  mode:'strict'
  settlement: Omit<NonNullable<Quote['settlement']>,'expiryHeight'>
  currentHeight(): Promise<number>
})
export type BuyerConfig = {
  origin: string
  network: 'testnet'
  operatorId: string
  merchantId: string
  wallet: BuyerWallet
  store: PurchaseStore
  resources: Record<string, ResourcePolicy>
  transport?: (url: string, init: RequestInit) => Promise<Response>
}
export type PaymentReceipt = {success:true, transaction:string, network:string, payer:string, amount:string}
export type BuyerResult = {operationId:string} & (
  | {status:'pending', retryAfterMs:number}
  | {status:'rejected' | 'review', code:string}
  | {status:'delivered', receipt:PaymentReceipt, response:Response}
)
type Submitted = Extract<Purchase,{payment:string}>
const network = 'stacks:2147483648'
const now = () => Math.floor(Date.now()/1000)
const encode = (data:unknown) => Buffer.from(JSON.stringify(data)).toString('base64')
const validTx = (id:unknown): id is string => typeof id === 'string' && /^(0x)?[a-f0-9]{64}$/.test(id)
function decode(header:string|null) {
  if (!header || header.length > 12288) throw Error('INVALID_HEADER')
  const bytes = Buffer.from(header,'base64')
  if (bytes.toString('base64') !== header) throw Error('INVALID_HEADER')
  return JSON.parse(bytes.toString())
}

function retryAt(response:Response) {
  const value = response.headers.get('retry-after')
  if (!value) return Date.now()+2000
  const date = /^\d+$/.test(value) ? Date.now()+Number(value)*1000 : Date.parse(value)
  if (!Number.isSafeInteger(date)) throw Error('INVALID_RETRY_AFTER')
  return Math.max(Date.now()+2000,date)
}

// M03 profile: exact registered URL, no body, no representation variants.
export function requestHash(url:string) {
  return hash('sha256','GET\n'+url)
}

export function createTollguardClient(config:BuyerConfig) {
  const {origin,operatorId,merchantId,wallet,store,resources,transport=fetch} = config
  const root = new URL(origin)
  if (config.network !== 'testnet' || root.protocol !== 'https:' || root.origin !== origin ||
      ![operatorId,merchantId].every(v=>/^[a-f0-9]{64}$/.test(v))) throw Error('INVALID_CONFIG')
  const pubkey = wallet.publicKey
  const payer = getAddressFromPublicKey(pubkey,'testnet')

  async function send(p: {secret:string,purchaseId:string}, op:Operation, url:string, extra:Record<string,string>={}) {
    const key = createPrivateKey({key:Buffer.from(p.secret,'base64'),type:'pkcs8',format:'der'})
    const headers = await signGet(url,op,{
      'tollguard-purchase-id':p.purchaseId, 'tollguard-merchant':merchantId,
      'tollguard-payer':payer,...extra,
    },key)
    const response = await transport(url,{method:'GET',headers,credentials:'omit',cache:'no-store',
      redirect:'error',signal:AbortSignal.timeout(15000)})
    if (response.redirected || (response.url && response.url !== url)) throw Error('UNEXPECTED_REDIRECT')
    return response
  }

  function matches(status:Record<string,unknown> & {confirmations?:{required:number}},q:Quote) {
    return !!status && !(status.payId !== q.payId || status.mode !== q.mode || status.network !== network ||
            status.quote !== 'admitted' || status.confirmations?.required !== q.depth ||
            (q.settlement && (status.settlementContract !== q.settlement.contract ||
              status.writerGeneration !== String(q.settlement.generation) ||
              status.guard !== q.settlement.guard || status.version !== q.settlement.version ||
              status.issuerKeyId !== q.settlement.issuerKeyId || status.expiryHeight !== q.settlement.expiryHeight)))
  }

  // Only a fresh status proof leaves the agent. No resumption or wallet authorization.
  async function inspect(operationId:string) {
    const p=journal(store).read(operationId)?.purchase
    if (!operationId || !p || p.operator!==operatorId || p.merchant!==merchantId ||
        p.payer!==payer || new URL(p.url).origin!==origin) throw Error('UNKNOWN_OPERATION')
    if (p.phase==='closed' && (!p.retained || p.retained.until<=Date.now())) throw Error('PROOF_EXPIRED')
    const proof=p.phase==='closed'?p.retained:p
    if (!proof || !('quote' in proof) || !proof.quote) throw Error('NO_STATUS_PROOF')
    const q=proof.quote
    if (q.operatorId!==operatorId || q.merchantId!==merchantId || q.payer!==payer)
      throw Error('STATUS_MISMATCH')
    const response=await send({secret:proof.secret,purchaseId:q.purchaseId},'status',origin+'/v1/payments/'+q.payId)
    if (response.status===429) throw Error('RATE_LIMITED')
    if (response.status!==200) throw Error(response.status===404?'UNKNOWN_OPERATION':'STATUS_UNAVAILABLE')
    const status=await response.json()
    const observed=status?.confirmations?.observed
    if (!matches(status,q) || (status.incident!==undefined && typeof status.incident!=='boolean') || !Number.isSafeInteger(observed) || observed<0 ||
        !['pending','submitted','included','confirmed','failed','reconciling'].includes(status.settlement) ||
        !['ungranted','reserved','served','uncertain'].includes(status.delivery) ||
        (status.txId!==undefined && !validTx(status.txId)) ||
        (status.settlement==='confirmed' && (observed<q.depth || !validTx(status.txId))))
      throw Error('STATUS_MISMATCH')
    const error=failure(status)
    return {...(error?{error,...(status.broadcast===false?{broadcast:false as const}:{})}:{}),
      network,mode:q.mode,sponsorship:q.sponsorship,payId:q.payId,amount:q.amount,
      txId:status.txId as string|undefined,settlement:status.settlement as string,delivery:status.delivery as string,
      incident:status.incident===true,observed:observed as number,required:q.depth}
  }

  async function run(operationId:string, start?:{path:string,maxSats:bigint}):Promise<BuyerResult> {
    const review = (code:string):BuyerResult => ({operationId,status:'review',code})
    const rejected = (code:string):BuyerResult => ({operationId,status:'rejected',code})
    const pending = (until:number):BuyerResult =>
      ({operationId,status:'pending',retryAfterMs:Math.max(0,until-Date.now())})
    if (!operationId || typeof operationId !== 'string' || operationId.length>256) return rejected('INVALID_OPERATION')
    try {
      const db = journal(store)
      let record = db.read(operationId)
      if (start) {
        const {path,maxSats} = start
        if (typeof maxSats !== 'bigint' || maxSats<=0n || typeof path !== 'string' || !path.startsWith('/') ||
            path.startsWith('//') || /[#\\]/.test(path)) return rejected('INVALID_REQUEST')
        const url = new URL(path,origin)
        if (url.href !== origin+path || url.origin !== origin ||
            new Set(url.searchParams.keys()).size !== url.searchParams.size) return rejected('INVALID_TARGET')
        if (record && (record.purchase.url !== url.href || record.purchase.maxSats !== String(maxSats)))
          return review('OPERATION_CONFLICT')
        if (!record) {
          if (!Object.hasOwn(resources,path)) return rejected('UNTRUSTED_RESOURCE')
          if (wallet.capability !== 'sponsored-origin-only') return rejected('WALLET_UNSUPPORTED')
          const secret = generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'der'})
          record = db.save(operationId,0,{
            phase:'draft',url:url.href,maxSats:String(maxSats),merchant:merchantId,operator:operatorId,payer,
            purchaseId:randomBytes(32).toString('hex'),secret:secret.toString('base64'),
          })
        }
      }
      if (!record) return review('UNKNOWN_OPERATION')
      const p = record.purchase
      if (p.operator !== operatorId || p.payer !== payer || p.merchant !== merchantId || new URL(p.url).origin !== origin)
        return review('OPERATION_CONFLICT')
      if (p.phase === 'closed') return p.code === 'ALREADY_DELIVERED' ? review(p.code) : rejected(p.code)
      if (p.phase === 'draft' && !start) return review('AUTHORIZATION_REQUIRED')
      if (p.phase === 'signing') return review('SIGNATURE_UNCERTAIN')
      const close = (r:Snapshot,code:string) => {
        db.save(operationId,r.revision,{phase:'closed',code,merchant:merchantId,operator:operatorId,payer,url:p.url,maxSats:p.maxSats,
          retained:{secret:p.secret,quote:'quote' in r.purchase?r.purchase.quote:undefined,until:Date.now()+7*86400000}})
      }

      async function outcome(state:Submitted, saved:Snapshot, response:Response, txId?:string) {
        const q = state.quote
        if (response.status === 202) {
          const location = response.headers.get('location')
          if (!location || new URL(location,origin).href !== origin+'/v1/payments/'+q.payId ||
              (await response.json()).payId !== q.payId) return review('INVALID_CONTINUATION')
          const nextCheck = retryAt(response)
          db.save(operationId,saved.revision,{...state,phase:'submitted',nextCheck})
          return pending(nextCheck)
        }
        if (response.status !== 200) {
          const error = await response.json().catch(()=>null)
          if ([409,422,429,503].includes(response.status) && sponsorshipErrors.has(error?.error))
            return review(error.error)
          if (response.status===429) return review('RATE_LIMITED')
          return review(response.status===409 ? 'DELIVERY_CONFLICT' : 'SUBMISSION_UNCERTAIN')
        }
        const receipt:PaymentReceipt = decode(response.headers.get('payment-response'))
        if (receipt?.success !== true || receipt.network !== network || receipt.amount !== q.amount ||
            receipt.payer !== payer || !validTx(receipt.transaction) || (txId && receipt.transaction !== txId))
          return review('INVALID_RECEIPT')
        // Buffer before marking delivered. A broken stream must never trigger another payment.
        const body = await response.arrayBuffer()
        const content = new Response(body,{status:200,headers:response.headers})
        close(saved,'ALREADY_DELIVERED')
        return {status:'delivered' as const,operationId,response:content,receipt}
      }

      if (p.phase !== 'draft') {
        if (p.quote.operatorId !== operatorId) return review('OPERATION_CONFLICT')
        if (Date.now() < p.nextCheck) return pending(p.nextCheck)
        const q = p.quote
        const response = await send(p,'status',origin+'/v1/payments/'+q.payId)
        if (response.status===429) return review('RATE_LIMITED')
        if (response.status !== 200) return review('STATUS_UNAVAILABLE')
        const status = await response.json()
        if (!matches(status,q)) return review('STATUS_MISMATCH')
        const reason=failure(status)
        if (reason) return review(reason)
        if (status.incident || status.settlement==='failed') return review('SETTLEMENT_UNCERTAIN')
        if (status.delivery !== 'ungranted') return review('DELIVERY_UNCERTAIN')
        if (['pending','submitted','included'].includes(status.settlement) && status.canResume === false) {
          const nextCheck = retryAt(response)
          db.save(operationId,record.revision,{...p,nextCheck})
          return pending(nextCheck)
        }
        if (status.settlement !== 'confirmed' || status.canResume !== true || !validTx(status.txId) ||
            !Number.isSafeInteger(status.confirmations.observed) || status.confirmations.observed<q.depth)
          return review('SETTLEMENT_UNCERTAIN')
        if (p.phase === 'resuming') return review('DELIVERY_UNCERTAIN')
        const claim = db.save(operationId,record.revision,{...p,phase:'resuming'})
        const resumed = await send(p,'resume',p.url,{'tollguard-resume':q.payId})
        return await outcome(p,claim,resumed,status.txId)
      }

      const draft = record
      const rejectOffer = (code:string) => {
        close(draft,code)
        return rejected(code)
      }
      const path = p.url.slice(origin.length)
      if (!Object.hasOwn(resources,path)) return rejectOffer('UNTRUSTED_RESOURCE')
      if (wallet.capability !== 'sponsored-origin-only') return rejectOffer('WALLET_UNSUPPORTED')
      const policy = resources[path]
      const response = await send(p,'quote',p.url)
      if (response.status !== 402) {
        if (response.status===429) return rejectOffer('RATE_LIMITED')
        if (response.status===503 && (await response.json().catch(()=>null))?.error==='SANDBOX_PAUSED')
          return rejectOffer('SANDBOX_PAUSED')
        return rejectOffer('OFFER_REQUIRED')
      }
      await response.body?.cancel()
      let q:Quote, signature:string|undefined
      try {
        const message = decode(response.headers.get('payment-required'))
        const tg = message.accepts[0].extra.tollguard
        q = tg.terms
        signature = tg.signature
        if (!['byos','managed'].includes(q.sponsorship) || !policy.sponsors[q.sponsorship] ||
            policy.sponsors[q.sponsorship] !== q.sponsor || tg.sponsorship?.mode !== q.sponsorship)
          return rejectOffer('UNSUPPORTED_SPONSORSHIP')
        const key = createPrivateKey({key:Buffer.from(p.secret,'base64'),type:'pkcs8',format:'der'})
        const x = createPublicKey(key).export({format:'jwk'}).x!
        if (q.operatorId !== operatorId || q.merchantId !== merchantId || q.payer !== payer ||
            q.purchaseId !== p.purchaseId || q.deliveryHash !== deliveryHash(x) ||
            q.requestHash !== requestHash(p.url) || q.subjectHash !== null ||
            q.resourceHash !== hash('sha256',policy.resource+':'+policy.version) ||
            q.depth !== policy.depth || q.mode !== policy.mode || q.payee !== policy.payee)
          return rejectOffer('BINDING_MISMATCH')
        checkOffer(message,p.url,q,now(),signature)
        if (BigInt(q.amount)>BigInt(p.maxSats)) return rejectOffer('LIMIT_EXCEEDED')
        if (response.headers.get('tollguard-quote-only')==='true') return rejectOffer('QUOTE_ONLY')
        if (policy.mode === 'strict' && q.settlement) {
          const {expiryHeight,...deployment} = q.settlement
          if (!isDeepStrictEqual(deployment,policy.settlement)) return rejectOffer('DEPLOYMENT_MISMATCH')
          const height = await policy.currentHeight()
          if (!Number.isSafeInteger(height) || height<0 || expiryHeight-height<4 || expiryHeight-height>24) return rejectOffer('STRICT_MARGIN')
        }
      } catch (error) {
        if (error instanceof ConcurrentUpdate) throw error
        return rejectOffer('INVALID_OFFER')
      }
      const nonce = await wallet.nextNonce()
      if (typeof nonce !== 'bigint' || nonce<0n || nonce>0xffffffffffffffffn) return rejectOffer('INVALID_NONCE')
      const tx = await unsignedPayment(q,pubkey,nonce,signature)
      const envelope = (bytes:Uint8Array) => encode({x402Version:2, accepted:paymentOption(q,signature),
        payload:{payId:q.payId,transaction:Buffer.from(bytes).toString('base64')}})
      const bytes = tx.serializeBytes()
      if (envelope(bytes).length>10240) return rejectOffer('HEADERS_TOO_LARGE')
      if (now()>=q.expires) return rejectOffer('QUOTE_EXPIRED')
      const signing = {...p,phase:'signing' as const,quote:q,signature,nonce:String(nonce)}
      const reserved = db.save(operationId,record.revision,signing)
      let signed:Buffer
      try { signed = Buffer.from(await wallet.signOrigin(bytes,structuredClone(q))) }
      catch { return review('SIGNATURE_UNCERTAIN') }
      try { await verifyPaymentBytes(signed,q,pubkey,nonce,signature) }
      catch { return review('WALLET_MISMATCH') }
      const submitted:Submitted = {...signing,phase:'submitted',payment:envelope(signed),nextCheck:0}
      const saved = db.save(operationId,reserved.revision,submitted)
      if (now()>=q.expires) return review('QUOTE_EXPIRED')
      if (policy.mode === 'strict' && q.settlement) {
        const height = await policy.currentHeight()
        if (!Number.isSafeInteger(height) || height<0 || q.settlement.expiryHeight-height<4 || q.settlement.expiryHeight-height>24)
          return review('STRICT_MARGIN')
      }
      const paid = await send(p,'pay',p.url,{'payment-signature':submitted.payment})
      return await outcome(submitted,saved,paid)
    } catch (error) {
      if (error instanceof ConcurrentUpdate) return pending(Date.now()+2000)
      return review('RECOVERY_REQUIRED')
    }
  }
  return {
    inspect,
    get:(path:string, options:{operationId:string,maxSats:bigint})=>run(options.operationId,{path,maxSats:options.maxSats}),
    resume:(operationId:string)=>run(operationId),
    async wait(operationId:string, signal?:AbortSignal):Promise<BuyerResult> {
      const deadline = Date.now()+120000
      if (signal?.aborted) return {status:'pending' as const,operationId,retryAfterMs:0}
      let result = await run(operationId)
      while (result.status === 'pending' && Date.now()+result.retryAfterMs<deadline && !signal?.aborted) {
        await sleep(result.retryAfterMs,undefined,{signal}).catch(()=>{})
        if (signal?.aborted) break
        result = await run(operationId)
      }
      return result
    },
  }
}
