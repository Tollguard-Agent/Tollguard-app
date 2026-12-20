import {gateway} from '../worker/cloudflare/edge.mjs'
import {payments} from './payments.mjs'
async function run(binding,data){
 const r=await binding.fetch('https://internal/run',{method:'POST',body:JSON.stringify(data)})
 if(!r.ok)throw Error('PREVIEW_FAILED')
 return r.json()
}
export default gateway(payments({
 async fee(env,q,nonce){if(nonce!==0n)throw Error('INVALID_PAYMENT');return '1000'},
 after:(env,attemptId,payId)=>run(env.SPONSOR,{attemptId}).then(result=>run(env.OBSERVER,{payId,bytes:result.bytes}))
}))
