// Local merchant test bridge only. No transaction is sent to a node or sponsor.
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { privateKeyToPublic, randomPrivateKey } from '@stacks/transactions'
import { deliveryHash, paymentOption, signGet, verifyGet, verifyPaymentBytes } from '@tollguard-stacks/protocol'
import { createTollguardClient, openPurchaseStore, requestHash, stacksWallet } from '@tollguard-stacks/sdk/buyer'

export async function checkBuyerStatus({operatorId,merchantId,issue,read,replay}) {
  const origin = 'https://reports.example'
  const dir = mkdtempSync(join(tmpdir(),'tg-db-'))
  const store = openPurchaseStore({path:join(dir,'agent.sqlite'),agentId:'test',key:randomBytes(32),create:true})
  const payer = randomPrivateKey()
  const wallet = stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>1n,
    authorize:async signer=>{signer.signOrigin(payer)}})
  const address = 'ST000000000000000000002AMW42H'
  let terms, result
  const client = createTollguardClient({
    origin,operatorId,merchantId,network:'testnet',wallet,store,
    resources:{'/daily':{resource:'daily',version:2,mode:'standard',depth:2,payee:address,sponsors:{byos:address}}},
    async transport(url,{headers:h}) {
      const op = h['tollguard-operation']
      if (op === 'status') {
        result = await read(terms.payId,h)
        assert.equal(result.code,200)
        assert.equal((await replay(terms.payId,h)).code,404)
        const other = await signGet(url,'status',{
          'tollguard-purchase-id':terms.purchaseId,'tollguard-payer':terms.payer,'tollguard-merchant':merchantId,
        },generateKeyPairSync('ed25519').privateKey)
        assert.equal((await read(terms.payId,other)).code,404)
        return Response.json(result.body)
      }
      const expected = terms?.deliveryHash ?? deliveryHash(h['tollguard-delivery-key'])
      await verifyGet(url,op,h,expected,async()=>true)
      if (op === 'quote') {
        const response = await issue({resource:'daily',purchaseId:h['tollguard-purchase-id'],
          payer:h['tollguard-payer'],requestHash:requestHash(url),deliveryHash:expected})
        assert.equal(response.code,200)
        terms = response.body.terms
        const message = {x402Version:2,resource:{url},accepts:[paymentOption(terms)]}
        return new Response(null,{status:402,headers:{'payment-required':Buffer.from(JSON.stringify(message)).toString('base64')}})
      }
      const envelope = JSON.parse(Buffer.from(h['payment-signature'],'base64'))
      await verifyPaymentBytes(Buffer.from(envelope.payload.transaction,'base64'),terms,wallet.publicKey,1n)
      return Response.json({error:'NOT_ADMITTED'},{status:503})
    },
  })
  try {
    const purchase = await client.get('/daily',{operationId:'job',maxSats:250n})
    assert.equal(purchase.code,'SUBMISSION_UNCERTAIN')
    // The facilitator has not admitted payment. The SDK must never turn issued into delivered.
    const recovered = await client.resume('job')
    assert.equal(recovered.code,'STATUS_MISMATCH')
    assert.equal(result.body.quote,'issued')
  } finally {
    store.close()
    rmSync(dir,{recursive:true,force:true})
  }
}
