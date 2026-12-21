import {trace,reasons} from '../worker/coordinator/trace.mjs'
import {deserializeTransaction,getAddressFromPrivateKey,sponsorTransaction} from '@stacks/transactions'
import {amount,fingerprint,inspectOrigin,inspectSigned,checkPayer,SponsorError,vault} from '@tollguard/sponsorship'
import {validate} from '../worker/coordinator/policy.mjs'
import {ledger} from '../worker/coordinator/ledger.mjs'

export function authority(storage,policy,env,chain,clock=Date.now){
 const {sponsor}=policy
 if(getAddressFromPrivateKey(env.PRIVATE_KEY,'testnet')!==sponsor||env.WALLET!==sponsor)throw Error('WRONG_WALLET')
 const box=vault(Buffer.from(env.BOX,'hex'))
 const book=ledger(storage,sponsor,clock)
 const sql=(q,...args)=>storage.sql.exec(q,...args)
 sql('CREATE TABLE IF NOT EXISTS signatures (id TEXT PRIMARY KEY, ciphertext TEXT NOT NULL)')
 const expired=q=>clock()>=q.expires*1000
 function lookup(order){
  const h=book.find(order.id)
  if(!h)return expired(order.terms)?{state:'denied',code:'QUOTE_EXPIRED'}:{state:'unknown'}
  if(h.digest!==fingerprint(order))throw Error('ORDER_CONFLICT')
  if(h.phase==='denied')return {state:'denied',code:'QUOTE_EXPIRED'}
  if(!h.tx)return {state:'signing'}
  const [row]=sql('SELECT ciphertext FROM signatures WHERE id=?',order.id)
  return {state:'signed',bytes:box.open(order.id,row.ciphertext),nonce:h.nonce}
 }
 async function signReserved(order,nonce){
  const {terms:q,id,origin}=order
  validate(q,policy)
  if(q.payId!==id)throw Error('ORDER_CONFLICT')
  const existing=lookup(order)
  if(existing.state!=='unknown')return existing
  const fee=amount(order.fee)
  trace(id,'signer_check',undefined,order.fee)
  const deny=code=>{
   trace(id,'signer_denied',code)
   return {state:'denied',code}
  }
  if(fee<1n||fee>10000n||q.issued*1000>clock()||expired(q))return deny('SPONSOR_POLICY')
  const payer=await inspectOrigin(q,origin)
  let wallet
  try{
   ;[wallet]=await Promise.all([chain.sponsor(sponsor),checkPayer(chain,q,payer.nonce)])
  }catch(e){
   if(e instanceof SponsorError&&reasons.has(e.message))return deny(e.message)
   throw e
  }
  if(wallet.busy||wallet.nonce!==amount(nonce))return deny('SPONSOR_NONCE_CONFLICT')
  if(wallet.available<fee)return deny('SPONSOR_INSUFFICIENT_STX')
  if(expired(q))return deny('QUOTE_EXPIRED')
  const conflict=book.reserve({id,payer:q.payer,digest:fingerprint(order),nonce,fee:Number(fee)})
  if(conflict)return book.find(id)?lookup(order):deny(conflict)
  book.transition(id,'reserved','signing')
  const tx=await sponsorTransaction({transaction:deserializeTransaction(origin),network:'testnet',
   sponsorPrivateKey:env.PRIVATE_KEY,sponsorNonce:wallet.nonce,fee})
  const decision={state:'signed',bytes:tx.serialize(),nonce}
  const txId=await inspectSigned(order,decision)
  // No bytes leave this object before the journal commits.
  storage.transactionSync(()=>{
   sql('INSERT INTO signatures VALUES (?,?)',id,box.seal(id,decision.bytes))
   sql("UPDATE holds SET phase='signed',tx=? WHERE id=? AND phase='signing'",txId,id)
   if(book.find(id).tx!==txId)throw Error('STALE_PHASE')
  })
  trace(id,'signer_signed',undefined,order.fee)
  return decision
 }
 async function reconcile(order){
  const {id}=order
  const result=lookup(order)
  if(result.state==='unknown')return false
  const h=book.find(id)
  if(h.phase==='spent')return true
  if(!h.tx&&expired(order.terms)&&h.phase!=='denied'){
   book.finish({attemptId:id,state:'denied',fee:order.fee})
   return false
  }
  if(!h.tx||await chain.observe(h.tx)!=='included')return false
  const wallet=await chain.sponsor(sponsor)
  if(wallet.busy||wallet.nonce!==BigInt(h.nonce)+1n)return false
  if(h.phase==='signed')book.transition(id,'signed','broadcasting')
  book.finish({attemptId:id,fee:order.fee,state:'spent',txId:h.tx,sponsorNonce:h.nonce})
  return true
 }
 return {lookup,signReserved,reconcile}
}
