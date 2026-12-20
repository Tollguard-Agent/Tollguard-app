import { relay } from './relay.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createPublicKey, hash } from 'node:crypto'
import {
  AuthType, Cl, PostConditionMode, TransactionSigner, deserializeTransaction,
  getAddressFromPrivateKey, getAddressFromPublicKey, nextVerification, privateKeyToPublic,
  randomPrivateKey, signMessageHashRsv, sponsorTransaction,
} from '@stacks/transactions'
import {
  checkOffer, paymentOption, commitment, deliveryHash, headerSize, quoteTuple, signGet, testnet, unsignedPayment, verifyGet, verifyPaymentBytes,
} from '../dist/index.js'
import { quote } from './fixture.mjs'

const url = 'https://merchant.example/reports?day=1'
const headersFor = q => ({
  'tollguard-purchase-id': q.purchaseId, 'tollguard-merchant': q.merchantId, 'tollguard-payer': q.payer,
})

test('P02 vectors and binding of every quote field', () => {
  assert.equal(commitment(quote('standard')), 'fbef2aa8118c935be5ec74de15475176d67608ef18936eebe45f1f2ef9363175')
  const q = quote('strict')
  const original = commitment(q)
  assert.equal(original, '86cc3520de1346a0fcb707ccc2760bde8a10654d740891c32d6c0956483cf9f8')
  const other = 'ab'.repeat(32)
  for (const [key, value] of Object.entries({
    merchantId: other, operatorId: other, payId: other, purchaseId: other, resourceHash: other,
    requestHash: other, deliveryHash: other, subjectHash: other, amount: '126', payer: q.payee,
    payee: q.payer, sponsor: q.payee, sponsorship: 'byos', depth: 1, issued: q.issued+1, expires: q.expires-1,
  })) assert.notEqual(commitment({...q, [key]: value}), original, key)
  for (const [key, value] of Object.entries({
    version: 2, generation: 8, expiryHeight: 10025, issuerKeyId: other,
    contract: q.payer + '.settlement-v2', guard: q.payer + '.guard-v2',
  })) assert.notEqual(commitment({...q, settlement: {...q.settlement, [key]: value}}), original, key)
})

test('P03 X11 reject mixed modes, unsupported sponsorship and malformed terms', () => {
  const q = quote('strict')
  for (const change of [
    {asset:'STX'}, {network:1}, {mode: 'standard'}, {settlement: null}, {mode: 'unknown'}, {depth: 0}, {payId:'01'},
    {sponsorship: 'self-paid'}, {sponsorship: undefined}, {sponsor: ''}, {expires:q.issued},
    {payer:'SP000000000000000000002Q6VF78'}, {expires:q.issued+121},
    ...['0','01','-1','1.1','18446744073709551616', 1].map(amount => ({amount})),
  ]) assert.throws(() => commitment({...q, ...change}))
})

for (const mode of ['standard', 'strict']) for (const sponsorship of ['managed', 'byos']) {
  test('offline payer → signed GET → sponsor ' + mode + ' ' + sponsorship, async t => {
    const payer = randomPrivateKey(), sponsor = randomPrivateKey(), issuer = randomPrivateKey()
    const {privateKey, publicKey} = generateKeyPairSync('ed25519')
    const q = {...quote(mode, sponsorship),
      payer: getAddressFromPrivateKey(payer, 'testnet'), sponsor: getAddressFromPrivateKey(sponsor, 'testnet'),
      deliveryHash: deliveryHash(publicKey.export({format:'jwk'}).x)}
    if (q.settlement) q.settlement.issuerKeyId = hash('sha256', Buffer.from(privateKeyToPublic(issuer), 'hex'))
    const Q = commitment(q)
    const signature = q.settlement ? signMessageHashRsv({privateKey: issuer, messageHash: Q}) : undefined
    await assert.rejects(unsignedPayment(q, privateKeyToPublic(sponsor), 4n, signature), /PAYER_MISMATCH/)
    const tx = await unsignedPayment(q, privateKeyToPublic(payer), 4n, signature)
    new TransactionSigner(tx).signOrigin(payer)
    assert.equal(tx.chainId, testnet.chainId)
    assert.equal(tx.transactionVersion, 128)
    assert.equal(tx.auth.authType, AuthType.Sponsored)
    assert.equal(tx.postConditionMode, PostConditionMode.Deny)
    assert.equal(tx.postConditions.values.length, 1)
    assert.equal(tx.payload.functionName.content, q.settlement ? 'settle' : 'transfer')
    if (q.settlement) assert.deepEqual(tx.payload.functionArgs, [quoteTuple(q), Cl.bufferFromHex(signature)])
    else assert.deepEqual(tx.payload.functionArgs, [
      Cl.uint(q.amount), Cl.principal(q.payer), Cl.principal(q.payee), Cl.some(Cl.bufferFromHex(Q)),
    ])
    const accepted = paymentOption(q, signature)
    checkOffer({x402Version:2, resource:{url}, accepts:[accepted]}, url, q, q.issued, signature)
    const envelope = {x402Version:2, accepted, payload:{payId:q.payId,
      transaction:Buffer.from(tx.serializeBytes()).toString('base64')}}
    const headers = await signGet(url, 'pay', {...headersFor(q),
      'payment-signature':Buffer.from(JSON.stringify(envelope)).toString('base64')}, privateKey)
    t.diagnostic('HTTP fields ' + headerSize(headers) + ' bytes')
    await verifyGet(url, 'pay', headers, q.deliveryHash, async()=>true)
    await relay(t, url, headers, q.deliveryHash)
    const decoded = JSON.parse(Buffer.from(headers['payment-signature'], 'base64'))
    const origin = deserializeTransaction(Buffer.from(decoded.payload.transaction, 'base64'))
    assert.equal(origin.serialize(), tx.serialize())
    const originHash = origin.verifyOrigin()
    const check = (wire, offer = q, policy) =>
      verifyPaymentBytes(wire, offer, privateKeyToPublic(payer), 4n, signature, policy)
    assert.deepEqual(await check(origin.serializeBytes()), {originHash, txId:null})
    await assert.rejects(check(origin.serializeBytes(), {...q, amount:'126'}))
    await assert.rejects(check(Buffer.concat([origin.serializeBytes(), Buffer.of(0)])), /BINDING_MISMATCH/)
    const final = await sponsorTransaction({transaction:origin, sponsorPrivateKey:sponsor, fee:300n, sponsorNonce:9n})
    assert.equal(final.verifyOrigin(), originHash)
    const policy = {nonce:9n, maxFee:300n}
    assert.deepEqual(await check(final.serializeBytes(), q, policy), {originHash, txId:final.txid()})
    await assert.rejects(check(final.serializeBytes(), q, {...policy, maxFee:299n}), /SPONSOR_POLICY/)
    await assert.rejects(check(final.serializeBytes(), q, {...policy, nonce:8n}), /SPONSOR_POLICY/)
    const wrong = await sponsorTransaction({transaction:deserializeTransaction(tx.serialize()),
      sponsorPrivateKey:randomPrivateKey(), fee:300n, sponsorNonce:9n})
    await assert.rejects(check(wrong.serializeBytes(), q, policy), /SPONSOR_MISMATCH/)
    const sc = final.auth.sponsorSpendingCondition
    const {pubKey} = nextVerification(originHash, AuthType.Sponsored, sc.fee, sc.nonce, sc.keyEncoding, sc.signature.data)
    assert.equal(getAddressFromPublicKey(pubKey.data, 'testnet'), q.sponsor)
    const altered = deserializeTransaction(final.serialize())
    altered.payload.functionArgs[0] = Cl.uint(126)
    assert.throws(()=>altered.verifyOrigin())
    assert.notEqual(final.txid(), tx.txid())
  })
}

test('RFC 9421 binding, fresh proof, atomic nonce claim, size limit', async () => {
  const key = generateKeyPairSync('ed25519').privateKey
  const expected = deliveryHash(createPublicKey(key).export({format:'jwk'}).x)
  const q = quote('standard')
  const h = await signGet(url,'resume',{...headersFor(q),'tollguard-resume':q.payId},key)
  const seen = new Set()
  const claim = async (k, nonce, expiry) => {
    assert.equal(k,expected)
    assert.ok(+expiry > Date.now())
    if (seen.has(nonce)) return false
    seen.add(nonce)
    return true
  }
  for (const name of [...Object.keys(headersFor(q)), 'tollguard-resume', 'signature', 'signature-input']) {
    await assert.rejects(verifyGet(url,'resume',{...h,[name]:h[name]+'a'},expected,claim))
  }
  await assert.rejects(verifyGet(url+'2','resume',h,expected,claim))
  await assert.rejects(verifyGet(url,'status',h,expected,claim))
  await assert.rejects(verifyGet(url,'resume',h,q.deliveryHash,claim))
  await assert.rejects(verifyGet(url,'resume',{...h,'payment-signature':'x'},expected,claim))
  assert.equal(seen.size,0)
  await verifyGet(url,'resume',h,expected,claim)
  await assert.rejects(verifyGet(url,'resume',h,expected,claim),/PROOF_REPLAY/)
  assert.throws(()=>headerSize({a:'x'.repeat(12288)}), /HEADERS_TOO_LARGE/)
})

test('X02 X03 X11 discovery and changed requirements cannot reach the wallet', () => {
  const q = quote('standard')
  const accepted = paymentOption(q)
  const message = {x402Version:2, resource:{url}, accepts:[accepted]}
  const check = (m, now = q.issued) => checkOffer(m, url, q, now)
  check(JSON.parse(JSON.stringify(message)))
  assert.throws(() => check({...message, accepts:[]}))
  assert.throws(() => check({...message, resource:{url:url+'2'}}))
  assert.throws(() => check(message, q.expires))
  const {extra} = accepted
  for (const change of [
    {network:'stacks:1'}, {asset:'STX'}, {scheme:'other'}, {amount:'1'}, {payTo:q.payer},
    {extra:{...extra, paymentFlow:undefined}}, {extra:{...extra,assetTransferMethod:'tollguard-stacks-strict-v1'}},
    ...[undefined, {mode:'self-paid'}, {mode:'byos',sponsorPrincipal:q.sponsor}].map(sponsorship =>
      ({extra:{...extra,tollguard:{...extra.tollguard,sponsorship}}})),
  ]) assert.throws(() => check({...message,accepts:[{...accepted,...change}]}), /BINDING_MISMATCH/)
})

test('HTTP proofs have a bounded lifetime including clock tolerance', async t => {
  const now = 1800000000000
  t.mock.timers.enable({apis:['Date'], now})
  const key = generateKeyPairSync('ed25519').privateKey
  const proof = await signGet(url,'quote',headersFor(quote('standard')),key)
  const check = () => verifyGet(url,'quote',proof,deliveryHash(proof['tollguard-delivery-key']),async()=>true)
  t.mock.timers.setTime(now-6000)
  await assert.rejects(check())
  t.mock.timers.setTime(now+65000)
  await check()
  t.mock.timers.tick(1000)
  await assert.rejects(check())
})
