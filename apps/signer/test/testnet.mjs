// Public reads and a fee simulation using an unsigned, synthetic payload only.
import assert from 'node:assert/strict'
import { randomPrivateKey,getAddressFromPrivateKey,privateKeyToPublic } from '@stacks/transactions'
import { unsignedPayment } from '@tollguard-stacks/protocol'
import { testnetNode } from '@tollguard/sponsorship'
import { quote } from '../../../packages/protocol/test/fixture.mjs'

const base='https://api.testnet.hiro.so'
const node=testnetNode(base,false,async(url,init)=>{
  assert.ok(url.startsWith(base+'/') && !url.endsWith('/v2/transactions'))
  return fetch(url,init)
})
const account='ST000000000000000000002AMW42H'
const key=randomPrivateKey()
const terms={...quote('standard'),payer:getAddressFromPrivateKey(key,'testnet')}
const tx=await unsignedPayment(terms,privateKeyToPublic(key),0n)
const payer=await node.payer(account)
const sponsor=await node.sponsor(account)
const fee=await node.estimate(tx.serialize())
for (const state of [payer,sponsor]) {
  assert.equal(typeof state.available,'bigint')
  assert.equal(typeof state.nonce,'bigint')
  assert.equal(typeof state.busy,'boolean')
}
assert.ok(fee>0n)
await assert.rejects(node.broadcast(tx.serialize()),/BROADCAST_DISABLED/)
console.log(JSON.stringify({utc:new Date().toISOString(),network:'testnet',availableSBTC:true,
  availableSTX:true,nonceIndex:true,estimatedMicroSTX:String(fee),broadcast:false}))
