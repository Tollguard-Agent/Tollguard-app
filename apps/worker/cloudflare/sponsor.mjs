import {worker} from '../dist/index.js'
import {testnetNode} from '@tollguard/sponsorship'
import {Buffer} from 'node:buffer'

// Testnet recovery only. Never claim queued payments, sign, or broadcast.
export default {
  async scheduled(_event,env) {
    if (!env.JOBS || !env.AUTHORITY) throw Error('MISSING_PRIVATE_BINDINGS')
    if (!/^[a-f0-9]{64}$/.test(env.VAULT_KEY??'')) throw Error('INVALID_KEY')
    if (!/^[a-f0-9]{64}$/.test(env.OPERATOR_ID??'') ||
        !/^ST[A-Z0-9]{26,40}$/.test(env.SPONSOR??'') ||
        !['managed','byos'].includes(env.MODE)) throw Error('INVALID_ROUTE')
    const id=await env.JOBS.nextRecovery(env.OPERATOR_ID,env.SPONSOR,env.MODE)
    if (!id) return
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error('INVALID_ATTEMPT')
    const authority={
      lookup:order=>env.AUTHORITY.lookup(order),
      reconcile:order=>env.AUTHORITY.reconcile(order),
      sign:async()=>{throw Error('SIGNING_DISABLED')}
    }
    const routes=[{mode:env.MODE,operatorId:env.OPERATOR_ID,sponsor:env.SPONSOR,authority}]
    const run=worker({jobs:env.JOBS,routes,chain:testnetNode('https://api.testnet.hiro.so',false),
      key:Buffer.from(env.VAULT_KEY,'hex')})
    await run(id,true)
  }
}
