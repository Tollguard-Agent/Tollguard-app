import {DurableObject,WorkerEntrypoint} from 'cloudflare:workers'
import {testnetNode} from '@tollguard/sponsorship'
import {transport} from '../worker/cloudflare/pilot.mjs'
import policy from '../../infra/sandbox/cloud.json' with {type:'json'}
import {authority} from './cloud-authority.mjs'

export class Wallet extends DurableObject {
 constructor(ctx,env){
  super(ctx,env)
  this.book=authority(ctx.storage,policy,env,testnetNode('https://api.testnet.hiro.so',false,transport))
 }
 ready(){return policy.sponsor}
 signReserved(order,nonce){return this.ctx.blockConcurrencyWhile(()=>this.book.signReserved(order,nonce))}
 lookup(order){return this.book.lookup(order)}
 reconcile(order){return this.ctx.blockConcurrencyWhile(()=>this.book.reconcile(order))}
}
const wallet=env=>env.WALLETS.getByName(policy.network+'/'+policy.sponsor)
export default class Signer extends WorkerEntrypoint {
 ready(){return wallet(this.env).ready()}
 signReserved(order,nonce){return wallet(this.env).signReserved(order,nonce)}
 lookup(order){return wallet(this.env).lookup(order)}
 reconcile(order){return wallet(this.env).reconcile(order)}
}
