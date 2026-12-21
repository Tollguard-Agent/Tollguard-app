import {trace} from './trace.mjs'
import {WorkerEntrypoint} from 'cloudflare:workers'
import {observer,hiro} from '../dist/observer.js'
import {checked,identity} from '../cloudflare/edge.mjs'
import {transport} from '../cloudflare/pilot.mjs'
import {validate} from './policy.mjs'
import policy from '../../../infra/sandbox/cloud.json' with {type:'json'}

export default class Watcher extends WorkerEntrypoint {
 fetch(){return new Response(null,{status:404})}
 async ready(){return (await identity(this.env,'observer',false)).writes}
 async observe(payId){
  if(!/^[a-f0-9]{64}$/.test(payId))throw Error('INVALID_ID')
  const db=checked(this.env,this.env.STAGE==='preview')
  return observer({
   async read(){
    const w=await db('tg_context',{payId,purpose:'observe'})
    if(w.terms.payId!==payId||validate(w.terms,policy)!==w.digest)throw Error('POLICY_MISMATCH')
    return w
   },
   save:async(w,e)=>{
    const result=await db('tg_observe',{payId,txId:w.txId,commitment:w.digest,started:w.started,revision:w.revision,...e})
    trace(payId,e.settlement)
    return result
   }
  },hiro('https://api.testnet.hiro.so',transport))(payId)
 }
}
