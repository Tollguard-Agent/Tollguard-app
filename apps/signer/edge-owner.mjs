// One isolated, loopback-only signer. The parent never passes a wallet key via IPC.
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {testnetNode} from '@tollguard/sponsorship'
import {signerServer,openAuthority} from './dist/index.js'
import {config,home,get,base} from './standard.mjs'
import {read} from './m09.mjs'
import {validate,policy} from '../worker/cloudflare/pilot.mjs'
import {commitment} from '@tollguard-stacks/protocol'
import {ceiling} from '../worker/edge-jobs.mjs'

process.umask(0o077)
const [action,id,digest,resource]=process.argv.slice(2)
if(process.argv.length!==6||!process.send||!['lookup','sign','recover'].includes(action)||![id,digest].every(x=>/^[a-f0-9]{64}$/.test(x)))throw Error('INVALID_SCOPE')
const plan=JSON.parse(read(home,'plan.json'))
const {signer}=config(plan)
const {payer:PAYER,payee:PAYEE,managed:WALLET}=plan.addresses
const scope={OPERATOR:plan.operatorId,MERCHANT:plan.merchantId,PAYER,PAYEE,WALLET}
const day=new Date().toISOString().slice(0,10)
const db=new DatabaseSync(signer.journal,{readOnly:true})
const spent=db.prepare("SELECT fee FROM orders WHERE state='settled' AND day=?").all(day).reduce((n,r)=>n+BigInt(r.fee),0n)
const busy=!!db.prepare("SELECT 1 FROM orders WHERE state IN ('signing','signed')").get()
db.close()
const auth=openAuthority({file:signer.journal,chain:testnetNode(base,false),
 key:Buffer.from(read(home,'managed-journal.key'),'hex'),privateKey:read(home,'managed.key'),
 policy:{...signer.policy,maxFee:10000n,daily:ceiling()}})
function guard(method){
 return async order=>{
  validate(order.terms,scope)
  if(policy(order.terms).resource!==resource||order.id!==id||order.terms.payId!==id||commitment(order.terms)!==digest||
   BigInt(order.fee)>10000n||BigInt(order.fee)<=0n)throw Error('ORDER_CONFLICT')
  if(method==='sign'&&(action!=='sign'||day!==new Date().toISOString().slice(0,10)))throw Error('SIGNING_DISABLED')
  if(method==='reconcile'&&action!=='recover')throw Error('RECOVERY_DISABLED')
  return auth[method](order)
 }
}
const server=signerServer({lookup:guard('lookup'),sign:guard('sign'),reconcile:guard('reconcile')},
 {cert:get('server.pem'),key:get('server.key'),ca:get('client.pem')},signer.clientFingerprint)
process.once('disconnect',()=>server.close(()=>{auth.close();process.exit()}))
server.listen(signer.port,'127.0.0.1')
await once(server,'listening')
process.send({spent:String(spent),busy,day})
