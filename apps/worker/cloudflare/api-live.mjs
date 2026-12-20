import {randomBytes} from 'node:crypto'
import {payments} from '../../api/payments.mjs'
import {gateway,identity} from './edge.mjs'
import {invoke,terms,validate} from './pilot.mjs'
const handle=payments({publicDemo:true,validate,async fee(env,quote,nonce){
 return (await invoke(env.SPONSOR,'preflight',{quote,nonce:String(nonce)})).fee
}})
export default gateway(undefined,{
 async preflight(env){
  const id=()=>randomBytes(32).toString('hex')
  const quote=terms(env,env.PAYER,id(),id())
  const [api,balances,tip]=await Promise.all([identity(env,'api',false),
   invoke(env.SPONSOR,'preflight',{quote}),invoke(env.OBSERVER,'tip',{})])
  return {quote,...balances,...tip,writes:api.writes,broadcast:false}
 },
 async handle(req,env,ctx,path,db,reply){
  const watch=/^payments\/([a-f0-9]{64})\/observe$/.exec(path)
  if(watch&&req.method==='POST')return reply(200,await invoke(env.OBSERVER,'observe',{payId:watch[1]}))
  return handle(req,env,ctx,path,db,reply)
 }
})
