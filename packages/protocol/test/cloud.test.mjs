import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes} from 'node:crypto'
import {randomPrivateKey,privateKeyToPublic,getAddressFromPrivateKey,TransactionSigner,deserializeTransaction} from '@stacks/transactions'
import {unsignedPayment,commitment} from '../dist/index.js'
import {ledger} from '../../../apps/worker/coordinator/ledger.mjs'
import {coordinator} from '../../../apps/worker/coordinator/engine.mjs'
import {authority} from '../../../apps/signer/cloud-authority.mjs'
import {terms} from '../../../apps/worker/cloudflare/pilot.mjs'
import policy from '../../../infra/sandbox/cloud.json' with {type:'json'}
import {vault} from '../../sponsorship/dist/index.js'

function storage(){
 const db=new DatabaseSync(':memory:')
 return {sql:{exec:(s,...args)=>db.prepare(s).all(...args)},transactionSync(fn){
  db.exec('BEGIN')
  try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}
 }}
}
const id=()=>randomBytes(32).toString('hex')
test('one active hold, durable 64-bit nonce, UTC limits and independent wallets',()=>{
 const s=storage()
 let now=0
 const load=()=>ledger(s,'wallet',()=>now)
 const reserve=(n,payer='alice',fee=10000)=>load().reserve({id:id(),digest:id(),payer,nonce:String(n),fee})
 const n=9007199254740993n
 function spend(i,payer){
  assert.equal(reserve(i,payer),null)
  const {id:key,nonce}=load().active(),tx=id()
  assert.equal(reserve(i+1n),'SPONSOR_BUSY')
  load().transition(key,'reserved','signing')
  load().transition(key,'signing','signed',tx)
  load().transition(key,'signed','broadcasting')
  load().finish({state:'spent',attemptId:key,fee:'10000',txId:tx,sponsorNonce:nonce})
 }
 assert.equal(reserve(n,'alice',10001),'SPONSOR_POLICY')
 spend(n)
 assert.equal(reserve(n),'SPONSOR_NONCE_CONFLICT')
 spend(n+1n)
 assert.equal(reserve(n+2n),'PAYER_DAILY_LIMIT')
 for(let i=2n;i<5n;i++)spend(n+i,String(i))
 assert.equal(reserve(n+5n,'bob'),'SPONSOR_BUDGET_EXCEEDED')
 now=86400000
 spend(n+5n)
 assert.throws(()=>ledger(s,'other'),/WALLET_MISMATCH/)
})
for(const fault of ['none','lost signature','lost broadcast','lost spent','lost signing','before broadcast','fee changed','signer nonce','sponsor busy','signer balance']){
 test('cloud recovery '+fault,async()=>{
  const payer=randomPrivateKey(),PRIVATE_KEY=randomPrivateKey()
  const sponsor=getAddressFromPrivateKey(PRIVATE_KEY,'testnet')
  const p={...policy,sponsor},key=randomBytes(32)
  const q=terms({PAYEE:p.payee,WALLET:sponsor,MERCHANT:p.merchantId,OPERATOR:p.operatorId},
    getAddressFromPrivateKey(payer,'testnet'),id(),id(),{resource:p.resource,url:p.origin+p.path})
  const tx=await unsignedPayment(q,privateKeyToPublic(payer),0n)
  new TransactionSigner(tx).signOrigin(payer)
  const j={...p,enabled:true,state:'queued',attemptId:q.payId,claimed:true,terms:q,commitment:commitment(q),
   payerNonce:'0',fee:'500',payId:q.payId,originBox:vault(key).seal(q.payId+':origin',tx.serialize())}
  let sent=0,signed=0,failed=false,estimates=0
  const drop=()=>{failed=true;throw Error('dropped')}
  const db=async(name,x)=>{
   if(name==='tg_sponsor_head'||name==='tg_claim')return {...j}
   if(name==='tg_progress'){
    if(fault==='before broadcast'&&x.state==='broadcasting'&&!failed)drop()
    Object.assign(j,x)
    if(fault==='lost '+x.state&&!failed)drop()
    return j
   }
   throw Error(name)
  }
  const chain={sponsor:async()=>({nonce:BigInt(sent),available:50000n,busy:fault==='sponsor busy'}),payer:async()=>({available:signed&&fault==='signer balance'?0n:125n,nonce:signed&&fault==='signer nonce'?1n:0n}),
   estimate:async()=>{estimates++;return fault==='fee changed'?15000n:500n},observe:async()=>sent?'included':'unknown',
   async broadcast(bytes){sent++;if(fault==='lost broadcast')drop();return deserializeTransaction(bytes).txid()}}
  const s=storage(),a=storage(),env={PRIVATE_KEY,WALLET:sponsor,BOX:id()}
  const restart=()=>{
   const signer=authority(a,p,env,chain)
   return coordinator({policy:p,chain,key,db,ledger:ledger(s,sponsor),authority:{...signer,async signReserved(...args){
    signed++
    const result=await signer.signReserved(...args)
    if(fault==='lost signature')drop()
    return result
   }}})
  }
  for(let k=0;k<5;k++){
   const run=restart()
   try{await Promise.all(Array.from({length:10},run))}catch(e){assert.equal(e.message,'dropped')}
   if(!ledger(s,sponsor).active()&&['spent','denied'].includes(j.state))break
  }
  assert.equal(estimates,0,'must not reprice the admitted payment')
  const expected={'lost signing':'SIGNING_INTERRUPTED','sponsor busy':'SPONSOR_NONCE_CONFLICT',
   'signer nonce':'PAYER_NONCE_MISMATCH','signer balance':'PAYER_INSUFFICIENT_SBTC'}[fault]
  assert.equal(j.error,expected)
  const denied=!!expected,review=fault==='before broadcast'
  assert.equal(j.state,denied?'denied':review?'review':'spent')
  assert.equal(sent,denied||review?0:1)
  assert.equal(signed,['lost signing','sponsor busy'].includes(fault)?0:1)
 })
}
test('M13 cutover carries one purchase and 479 microSTX without inheriting the old nonce',()=>{
 const s=storage(),book=ledger(s,policy.sponsor,()=>Date.parse('2026-12-21T10:00Z'))
 const payer='ST1NB7PTCJDB6C7MZV4FXNE717XQKF5926K7KJS4B'
 const hold=(payer,n,fee)=>book.reserve({payer,id:id(),digest:id(),fee,nonce:String(n)})
 for(let i=0;i<4;i++){
  if(i===1)assert.equal(hold(payer,i,500),'PAYER_DAILY_LIMIT')
  assert.equal(hold(i?String(i):payer,i,10000),null)
  const {id:key,nonce}=book.active(),tx=id()
  book.transition(key,'reserved','signing')
  book.transition(key,'signing','signed',tx)
  book.transition(key,'signed','broadcasting')
  book.finish({state:'spent',attemptId:key,fee:'10000',txId:tx,sponsorNonce:nonce})
 }
 assert.equal(hold('bob',4,9522),'SPONSOR_BUDGET_EXCEEDED')
 assert.equal(hold('bob',4,9521),null)
})

test('fee buffer covers small changes and never exceeds the per-payment budget',async()=>{
 const {sponsorFee}=await import('../../../apps/worker/coordinator/policy.mjs')
 assert.equal(sponsorFee(462n),509n)
 assert.equal(sponsorFee(9800n),10000n)
 assert.throws(()=>sponsorFee(10001n),/FEE_OUT_OF_RANGE/)
 assert.throws(()=>sponsorFee(0n),/FEE_OUT_OF_RANGE/)
})

test('M14.9 · authenticated status exposes denial only before broadcast',async()=>{
 const {payments}=await import('../../../apps/api/payments.mjs')
 const {generateKeyPairSync}=await import('node:crypto')
 const {signGet,deliveryHash}=await import('../dist/index.js')
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const env={OPERATOR:policy.operatorId,MERCHANT:policy.merchantId,PAYEE:policy.payee,WALLET:policy.sponsor}
 const target={origin:policy.origin,url:policy.origin+policy.path,resource:policy.resource}
 const q=terms(env,getAddressFromPrivateKey(randomPrivateKey(),'testnet'),id(),deliveryHash(publicKey.export({format:'jwk'}).x),target)
 const url=policy.origin+'/v1/payments/'+q.payId
 const view={terms:q,commitment:commitment(q),delivery:'ungranted',settlement:'failed',state:'denied',observed:0,incident:false}
 const db=async name=>name==='tg_context'?view:true
 async function status(){
  const headers=await signGet(url,'status',{'tollguard-purchase-id':q.purchaseId,'tollguard-merchant':q.merchantId,'tollguard-payer':q.payer},privateKey)
  return payments({target})(new Request(url,{headers}),env,{},'buyer/payments/'+q.payId,db,(code,data)=>data)
 }
 assert.equal((await status()).error,'SPONSOR_DENIED')
 view.error='SPONSOR_NONCE_CONFLICT'
 const result=await status()
 assert.equal(result.error,view.error)
 assert.equal(result.broadcast,false)
 assert.equal(result.canResume,false)
 view.state='review'
 assert.equal((await status()).error,undefined)
 view.state='denied'
 view.txId=id()
 assert.equal((await status()).broadcast,undefined)
})

test('M14.9 · trace only includes approved fields',async t=>{
 const {trace}=await import('../../../apps/worker/coordinator/trace.mjs')
 const log=t.mock.method(console,'log',()=>{})
 const key=id()
 trace('bad','signed')
 trace(key,'not a valid stage')
 trace(key,'dependency_error','private message','invalid')
 trace(key,'denied','QUOTE_EXPIRED','500')
 assert.deepEqual(log.mock.calls.map(c=>c.arguments[0]),[
  {service:'sandbox',payId:key,stage:'dependency_error'},
  {service:'sandbox',payId:key,stage:'denied',code:'QUOTE_EXPIRED',feeMicroStx:'500'}
 ])
})
