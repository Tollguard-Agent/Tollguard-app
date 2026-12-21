import {sponsorTransaction,deserializeTransaction} from '@stacks/transactions'
import {inspectOrigin,inspectSigned,vault} from '@tollguard/sponsorship'
import {commitment} from '@tollguard-stacks/protocol'
import {privateWorker} from '../worker/cloudflare/edge.mjs'
export default privateWorker('sponsor',async(db,env,{attemptId})=>{
 const j=await db('tg_claim',{attemptId})
 if(!j.claimed||j.state!=='queued'||j.fee!=='1000'||j.terms.amount!=='125'||j.terms.mode!=='standard'||
    j.terms.operatorId!==env.OPERATOR||j.terms.merchantId!==env.MERCHANT||commitment(j.terms)!==j.commitment)throw Error()
 const box=vault(Buffer.from(env.VAULT,'hex'))
 const origin=box.open(attemptId+':origin',j.originBox)
 if(String((await inspectOrigin(j.terms,origin)).nonce)!==j.payerNonce)throw Error()
 const update=(state,extra)=>db('tg_progress',{attemptId,generation:j.generation,state,...extra})
 await update('signing')
 const tx=await sponsorTransaction({transaction:deserializeTransaction(origin),sponsorPrivateKey:env.FIXTURE_KEY,
   sponsorNonce:0n,fee:BigInt(j.fee),network:'testnet'})
 const bytes=tx.serialize()
 const txId=await inspectSigned({id:attemptId,terms:j.terms,origin,fee:j.fee},{state:'signed',bytes,nonce:'0'})
 await update('signed',{txId,sponsorNonce:'0',signedBox:box.seal(attemptId+':signed',bytes)})
 // Synthetic state transitions only. No chain transport.
 await update('broadcasting')
 await update('submitted')
 return {bytes}
})
