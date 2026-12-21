// Test agent sharing a journal across processes. The parent holds the wallet.
import { once } from 'node:events'
import { createTollguardClient, openPurchaseStore } from '@tollguard-stacks/sdk/buyer'

const [{settings,storage,options,publicKey}] = await once(process,'message')
async function rpc(message) {
  const reply = once(process,'message')
  process.send(message)
  return (await reply)[0]
}
const store = openPurchaseStore(storage)
const client = createTollguardClient({
  ...settings, store,
  wallet:{
    publicKey, capability:'sponsored-origin-only',
    nextNonce:async()=>3n,
    signOrigin:bytes=>rpc({kind:'wallet',bytes}),
  },
  async transport(url,{signal,...init}) {
    const {body,...response} = await rpc({kind:'request',url,init})
    return new Response(body,response)
  },
})
const result = await client.get('/daily',options)
store.close()
process.send({kind:'result',status:result.status})
process.disconnect()
