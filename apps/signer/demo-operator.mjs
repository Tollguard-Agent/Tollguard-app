// Receives a public pay-id. No buyer wallet access, no automatic retransmission.
import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {testnetNode} from '@tollguard/sponsorship'
import {root,read,write} from './m09.mjs'
import {isolated,request,checkPilot} from './edge-pilot.mjs'
import {checked} from '../worker/cloudflare/edge.mjs'
import {validate,demo,policy} from '../worker/cloudflare/pilot.mjs'
import {processOrder} from '../worker/edge-jobs.mjs'
const [cmd,id]=process.argv.slice(2)
const dir=join(root,'edge-production')
const file=role=>JSON.parse(read(dir,role+'.json'))
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)}
async function settle(send){
 ensure(/^[a-f0-9]{64}$/.test(id),'INVALID_PAY_ID')
 const api=file('api'),env=file('sponsor'),db=checked(api,false)
 const context=()=>db('tg_context',{payId:id})
 const {terms:q,state}=await context()
 validate(q,env)
 ensure(policy(q)===demo&&q.payId===id,'UNAUTHORIZED_RESOURCE')
 const run=recover=>isolated(recover?'recover':'sign',q,authority=>processOrder({
  db:checked(file(recover?'recovery':'sponsor'),false),q,env,recover,authority,key:Buffer.from(api.VAULT,'hex'),
  chain:testnetNode('https://api.testnet.hiro.so',!recover)}))
 if(send){
  ensure(process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST==='yes'&&state==='queued','SEND_DISABLED')
  let marker='demo-attempt'
  const journal=new DatabaseSync(join(root,'m09/standard/journal.sqlite'),{readOnly:true})
  try{
   for(let n=2;existsSync(join(dir,marker));n++){
    const prior=read(dir,marker)
    const previous=await db('tg_context',{payId:prior})
    const denied=journal.prepare("SELECT 1 FROM orders WHERE id=? AND state='denied' AND result='FEE_CHANGED' AND txid IS NULL AND nonce IS NULL").get(prior)
    ensure(n<=3&&prior!==id&&denied&&previous.state==='denied'&&!previous.txId&&previous.delivery==='ungranted','PREVIOUS_UNCERTAIN')
    marker='demo-attempt-'+n
   }
   write(dir,marker,id)
  }finally{journal.close()}
  const next=await run(false)
  console.log({id,next})
  ensure(next==='submitted','RECONCILIATION_REQUIRED')
 }else{
  ensure(['demo-attempt','demo-attempt-2','demo-attempt-3'].some(m=>existsSync(join(dir,m))&&read(dir,m)===id),'UNKNOWN_OPERATION')
  if(state!=='spent')console.log('recovery',await run(true))
 }
 for(let i=0;i<50;i++){
  await sleep(3000)
  await request('/payments/'+id+'/observe','POST')
  const v=await context()
  const {txId,observed,settlement,incident,delivery}=v
  console.log({txId,observed,settlement,incident,delivery})
  ensure(!incident&&settlement!=='failed','SETTLEMENT_FAILED')
  if(settlement!=='confirmed'||observed<2)continue
  if(v.state!=='spent')await run(true)
  ensure((await context()).state==='spent','RECOVERY_PENDING')
  return
 }
 throw Error('PENDING_CONFIRMATIONS')
}
try{
 if(cmd==='check')await checkPilot(false)
 else if(cmd==='send'||cmd==='recover')await settle(cmd==='send')
 else throw Error('INVALID_COMMAND')
}catch(e){console.error(/^[A-Z_]+$/.test(e.message)?e.message:'OPERATOR_FAILED');process.exitCode=1}
