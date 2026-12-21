import {DurableObject,WorkerEntrypoint} from 'cloudflare:workers'
import {testnetNode} from '@tollguard/sponsorship'
import {checked} from '../cloudflare/edge.mjs'
import {transport} from '../cloudflare/pilot.mjs'
import {coordinator} from './engine.mjs'
import {ledger} from './ledger.mjs'
import policy from '../../../infra/sandbox/cloud.json' with {type:'json'}

export class Coordinator extends DurableObject {
 constructor(ctx,env){
  super(ctx,env)
  this.book=ledger(ctx.storage,policy.sponsor)
  this.tick=coordinator({policy,db:checked(env,false),ledger:this.book,authority:env.SIGNER,
   chain:testnetNode('https://api.testnet.hiro.so',true,transport),key:Buffer.from(env.VAULT,'hex')})
 }
 async ready(){
  if(this.until>Date.now())return true
  const [wallet,watcher,h]=await Promise.all([this.env.SIGNER.ready(),this.env.WATCHER.ready(),checked(this.env,false)('tg_sponsor_head',{})])
  if(!watcher||wallet!==policy.sponsor||h.sponsor!==wallet||h.merchantId!==policy.merchantId||h.operatorId!==policy.operatorId)return false
  this.until=Date.now()+60000
  return true
 }
 async wake(){
  const s=this.ctx.storage
  if((await s.getAlarm()??Infinity)>Date.now()+500)await s.setAlarm(Date.now()+100)
 }
 async alarm(){
  const s=this.ctx.storage
  await s.setAlarm(Date.now()+30000)
  const prior=this.book.active()
  const result=await this.tick()
  if(/^[A-Z_]+$/.test(result))console.warn('Sponsorship declined',result)
  const row=this.book.active()??prior
  if(row?.tx&&['broadcasting','spent'].includes(row.phase)){
   await s.put('observe',row.id)
  }
  const id=await s.get('observe')
  if(id){
   await this.env.WATCHER.observe(id)
   if(!this.book.active())await s.delete('observe')
  }
  if(result==='idle'||result==='paused'||result==='review'){
   if(await s.getAlarm()>Date.now()+10000)await s.deleteAlarm()
   return
  }
  await s.setAlarm(Date.now()+5000)
 }
}
export default class Scheduler extends WorkerEntrypoint {
 ready(){return this.env.JOBS.getByName(policy.network+'/'+policy.sponsor).ready()}
 wake(){return this.env.JOBS.getByName(policy.network+'/'+policy.sponsor).wake()}
 scheduled(){return this.wake()}
}
