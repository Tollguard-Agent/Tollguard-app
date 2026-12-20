import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {randomBytes} from 'node:crypto'
import {commitment,unsignedPayment} from '../packages/protocol/dist/index.js'
import {vault} from '../packages/sponsorship/dist/index.js'
import {terms,funds} from '../apps/worker/cloudflare/pilot.mjs'
import {processOrder,ceiling} from '../apps/worker/edge-jobs.mjs'
const {getAddressFromPrivateKey,privateKeyToPublic,randomPrivateKey,TransactionSigner,sponsorTransaction,
 deserializeTransaction}=createRequire(new URL('../apps/signer/package.json',import.meta.url))('@stacks/transactions')
const id=()=>randomBytes(32).toString('hex')
const addr=k=>getAddressFromPrivateKey(k,'testnet')
const payer=randomPrivateKey(),sponsor=randomPrivateKey()
const env={OPERATOR:id(),MERCHANT:id(),PAYER:addr(payer),WALLET:addr(sponsor),PAYEE:addr(randomPrivateKey()),PUBLIC_KEY:privateKeyToPublic(payer)}
const q=terms(env,env.PAYER,id(),id())
test('pilot checks liquid sBTC, sponsor STX, fee ceilings and both nonce indexes',async()=>{
 const data={payer:{available:125n,nonce:4n},sponsor:{available:10000n,nonce:2n},fee:10000n}
 const chain={payer:async()=>data.payer,sponsor:async()=>data.sponsor,estimate:async()=>data.fee}
 assert.equal((await funds(chain,env,q,'4')).fee,'10000')
 for(const [obj,k,v,msg] of [[data.payer,'available',124n,/PAYER_INSUFFICIENT_SBTC/],
  [data.sponsor,'available',9999n,/SPONSOR_INSUFFICIENT_STX/],[data,'fee',10001n,/FEE_OUT_OF_RANGE/],
  [data.payer,'busy',true,/PAYER_NONCE_CONFLICT/],[data.sponsor,'busy',true,/SPONSOR_NONCE_CONFLICT/]]){
  const old=obj[k];obj[k]=v
  await assert.rejects(funds(chain,env,q),msg)
  obj[k]=old
 }
 await assert.rejects(funds(chain,env,q,'5'),/PAYER_NONCE_CONFLICT/)
 await assert.rejects(funds(chain,env,{...q,amount:'126'}),/POLICY_MISMATCH/)
 assert.equal(ceiling('2026-12-20'),10000n)
 assert.equal(ceiling('2026-12-21'),10000n)
})
test('lost submission response reconciles the exact sponsored bytes with no second signature or send',async()=>{
 const key=randomBytes(32),attemptId=q.payId
 const tx=await unsignedPayment(q,env.PUBLIC_KEY,4n)
 new TransactionSigner(tx).signOrigin(payer)
 const row={payId:attemptId,terms:q,commitment:commitment(q),fee:'417',payerNonce:'4',state:'queued',generation:0,
  originBox:vault(key).seal(attemptId+':origin',tx.serialize())}
 let sends=0,signs=0,result,confirmed=false
 const db=async(name,p)=>{
  if(name==='tg_identity')return {writes:true}
  assert.equal(p.attemptId,attemptId)
  if(name==='tg_claim'){
   if(row.state==='spent')return {claimed:false}
   return {...row,claimed:true,generation:++row.generation}
  }
  assert.equal(name,'tg_progress')
  assert.equal(p.generation,row.generation)
  if(p.state==='signed')Object.assign(row,p)
  row.state=p.state
  return {state:p.state}
 }
 const authority={async sign(order){
  signs++
  const signed=await sponsorTransaction({transaction:deserializeTransaction(order.origin),sponsorPrivateKey:sponsor,
    sponsorNonce:2n,fee:417n,network:'testnet'})
  result={state:'signed',bytes:signed.serialize(),nonce:'2'}
  return result
 },lookup:async()=>result,reconcile:async()=>true}
 const chain={broadcast:async()=>{sends++;throw Error('ACK_LOST')},observe:async txId=>{
  assert.equal(txId,row.txId)
  return confirmed?'included':'unknown'
 }}
 const run=recover=>processOrder({db,env,q,authority,chain,key,recover})
 await assert.rejects(run(false),/RECOVERY_REQUIRED/)
 assert.equal(row.state,'broadcasting')
 assert.equal(await run(true),'broadcasting')
 confirmed=true
 assert.equal(await run(true),'spent')
 assert.equal(await run(true),'unclaimed')
 assert.deepEqual([signs,sends],[1,1])
})
