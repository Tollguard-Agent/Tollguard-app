import {observer,hiro,chainTip} from '../dist/observer.js'
import {transport,validate} from './pilot.mjs'
import {privateWorker} from './edge.mjs'
const read=hiro('https://api.testnet.hiro.so',transport)
export default privateWorker('observer',undefined,async(path,env,{payId},db)=>{
 if(path==='tip')return {height:(await chainTip(read)).height}
 if(path!=='observe'||!/^[a-f0-9]{64}$/.test(payId))throw Error('NOT_FOUND')
 const store={
  async read(){
   const w=await db('tg_context',{payId,purpose:'observe'})
   validate(w.terms,env)
   if(w.terms.payId!==payId)throw Error('POLICY_MISMATCH')
   return w
  },
  save:(w,e)=>db('tg_observe',{payId,txId:w.txId,commitment:w.digest,started:w.started,revision:w.revision,...e})
 }
 return observer(store,read)(payId)
})
