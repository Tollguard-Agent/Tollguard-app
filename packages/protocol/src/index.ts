import { isDeepStrictEqual } from 'node:util'
import { hash } from 'node:crypto'
import {
  AddressHashMode, AuthType, Cl, Pc, PostConditionMode, PubKeyEncoding,
  createSingleSigSpendingCondition, deserializeTransaction, getAddressFromPublicKey,
  isSingleSig, makeUnsignedContractCall, nextVerification, publicKeyFromSignatureRsv,
} from '@stacks/transactions'
export * from './proof.js'

export const testnet = {
  chainId: 2147483648,
  token: 'SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1.sbtc-token',
  asset: 'sbtc-token',
  sourceSha256: '8f0a0edd55fa25613aac50769cf18a671227333850950d4f7f1f913ea0a9c8d1',
} as const

type Settlement = {
  contract: string
  version: number
  guard: string
  generation: number
  issuerKeyId: string
  expiryHeight: number
}
export type Quote = {
  operatorId: string
  merchantId: string
  payId: string
  purchaseId: string
  deliveryHash: string
  requestHash: string
  resourceHash: string
  subjectHash: string | null
  payer: string
  payee: string
  amount: string
  sponsorship: 'managed' | 'byos'
  sponsor: string
  depth: 1 | 2
  issued: number
  expires: number
} & ({ mode: 'standard', settlement: null } | { mode: 'strict', settlement: Settlement })

function fixed(hex: string, bytes = 32) {
  if (typeof hex !== 'string' || hex.length !== bytes * 2 || !/^[a-f0-9]+$/.test(hex))
    throw Error('INVALID_BUFFER')
  return Cl.bufferFromHex(hex)
}

function positive(value: number) {
  if (!Number.isSafeInteger(value) || value <= 0) throw Error('INVALID_UINT')
  return Cl.uint(value)
}

function principal(value: string, contract = false) {
  if (!/^S[TN][A-Z0-9]+$/.test(value.split('.')[0]) ||
      value.split('.').length !== (contract ? 2 : 1)) throw Error('INVALID_PRINCIPAL')
  const cv = Cl.principal(value)
  if (cv.value !== value || (contract && !/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(value.split(".")[1]))) throw Error('INVALID_PRINCIPAL')
  return cv
}

// Only these typed terms enter Q. The trusted network and token are constant in v1.
export function quoteTuple(q: Quote) {
  const keys = ['operatorId','merchantId','payId','purchaseId','deliveryHash','requestHash','resourceHash',
    'subjectHash','payer','payee','amount','sponsorship','sponsor','depth','issued','expires','mode','settlement']
  if (Object.keys(q).some(k => !keys.includes(k)) || (q.settlement && Object.keys(q.settlement).some(k =>
      !['contract','version','guard','generation','issuerKeyId','expiryHeight'].includes(k))))
    throw Error('UNEXPECTED_TERM')
  if (q.sponsorship !== 'managed' && q.sponsorship !== 'byos') throw Error('UNSUPPORTED_SPONSORSHIP')
  if (q.mode === 'strict' ? !q.settlement : q.mode !== 'standard' || q.settlement !== null)
    throw Error('INVALID_MODE')
  if (typeof q.amount !== 'string' || !/^[1-9][0-9]{0,19}$/.test(q.amount) ||
      BigInt(q.amount) > 0xffffffffffffffffn) throw Error('INVALID_AMOUNT')
  if (q.expires <= q.issued || q.expires - q.issued > 120) throw Error('INVALID_WINDOW')
  if (q.depth !== 1 && q.depth !== 2) throw Error('INVALID_DEPTH')
  const s = q.settlement
  return Cl.tuple({
    domain: Cl.stringAscii('tollguard'), profile: Cl.uint(1), network: Cl.uint(testnet.chainId),
    mode: Cl.stringAscii(q.mode),
    operator: fixed(q.operatorId), merchant: fixed(q.merchantId), pay: fixed(q.payId),
    purchase: fixed(q.purchaseId), delivery: fixed(q.deliveryHash),
    request: fixed(q.requestHash), resource: fixed(q.resourceHash),
    subject: q.subjectHash === null ? Cl.none() : Cl.some(fixed(q.subjectHash)),
    payer: principal(q.payer), payee: principal(q.payee), amount: Cl.uint(q.amount),
    token: principal(testnet.token, true), asset: Cl.stringAscii(testnet.asset),
    destination: principal(s ? s.contract : testnet.token, true),
    entrypoint: Cl.stringAscii(s ? 'settle' : 'transfer'),
    sponsorship: Cl.stringAscii(q.sponsorship), sponsor: principal(q.sponsor),
    depth: Cl.uint(q.depth), issued: positive(q.issued), expires: positive(q.expires),
    strict: s ? Cl.some(Cl.tuple({
      version: positive(s.version), guard: principal(s.guard, true),
      generation: positive(s.generation), issuer: fixed(s.issuerKeyId), expiry: positive(s.expiryHeight),
    })) : Cl.none(),
  })
}

export function commitment(q: Quote) {
  return hash('sha256', Buffer.from(Cl.serialize(quoteTuple(q)), 'hex'))
}

function checkIssuer(q: Quote, issuerSignature?: string) {
  if (q.settlement) {
    const sig = fixed(issuerSignature ?? '', 65)
    const issuer = publicKeyFromSignatureRsv(commitment(q), sig.value)
    if (hash('sha256', Buffer.from(issuer, 'hex')) !== q.settlement.issuerKeyId)
      throw Error('ISSUER_MISMATCH')
  }
}

// Offline constructor. Authorization, admission and broadcast belong to separate components.
export async function unsignedPayment(q: Quote, publicKey: string, nonce: bigint, issuerSignature?: string) {
  const tuple = quoteTuple(q)
  if (getAddressFromPublicKey(publicKey, 'testnet') !== q.payer) throw Error('PAYER_MISMATCH')
  checkIssuer(q, issuerSignature)
  const [contractAddress, contractName] = (q.settlement?.contract ?? testnet.token).split('.')
  if (q.mode === 'standard' && issuerSignature !== undefined) throw Error('INVALID_MODE')
  return makeUnsignedContractCall({
    network: 'testnet', publicKey, sponsored: true, nonce, fee: 0n,
    contractAddress, contractName, validateWithAbi: false,
    functionName: q.mode === 'standard' ? 'transfer' : 'settle',
    functionArgs: q.mode === 'standard'
      ? [Cl.uint(q.amount), Cl.principal(q.payer), Cl.principal(q.payee), Cl.some(fixed(commitment(q)))]
      : [tuple, fixed(issuerSignature ?? '', 65)],
    postConditionMode: PostConditionMode.Deny,
    postConditions: [Pc.origin().willSendEq(q.amount).ft(testnet.token, testnet.asset)],
  })
}

// q must come from the trusted offer store. Rebuild the authorized call and compare
// its entire serialization, including the postconditions and sponsor placeholder.
export async function verifyPaymentBytes(
  bytes: Uint8Array, q: Quote, payerPublicKey: string, payerNonce: bigint,
  issuerSignature?: string, sponsor?: {nonce: bigint, maxFee: bigint},
) {
  const wire = Buffer.from(bytes)
  const tx = deserializeTransaction(wire)
  const expected = await unsignedPayment(q, payerPublicKey, payerNonce, issuerSignature)
  if (tx.auth.authType !== AuthType.Sponsored || !isSingleSig(tx.auth.spendingCondition) ||
      !isSingleSig(expected.auth.spendingCondition)) throw Error('INVALID_ORIGIN')
  const originHash = tx.verifyOrigin()
  expected.auth.spendingCondition.signature = tx.auth.spendingCondition.signature
  if (sponsor) {
    const sc = tx.auth.sponsorSpendingCondition
    if (!isSingleSig(sc) || sc.nonce !== sponsor.nonce || sc.fee <= 0n || sc.fee > sponsor.maxFee)
      throw Error('SPONSOR_POLICY')
    const {pubKey} = nextVerification(originHash, AuthType.Sponsored, sc.fee, sc.nonce,
      PubKeyEncoding.Compressed, sc.signature.data)
    if (getAddressFromPublicKey(pubKey.data, 'testnet') !== q.sponsor) throw Error('SPONSOR_MISMATCH')
    const condition = createSingleSigSpendingCondition(AddressHashMode.P2PKH, pubKey.data, sc.nonce, sc.fee)
    condition.signature = sc.signature
    expected.setSponsor(condition)
  }
  if (!wire.equals(expected.serializeBytes())) throw Error('BINDING_MISMATCH')
  return {originHash, txId: sponsor ? tx.txid() : null}
}

// Private test profile. This network label does not claim CAIP registration.
export function paymentOption(q: Quote, signature?: string) {
  const Q = commitment(q)
  if (q.mode === 'strict') checkIssuer(q, signature)
  else if (signature !== undefined) throw Error('INVALID_MODE')
  return {
    scheme: 'exact', network: 'stacks:2147483648', amount: q.amount,
    asset: testnet.token + '::' + testnet.asset, payTo: q.payee, maxTimeoutSeconds: q.expires - q.issued,
    extra: {
      paymentFlow: 'upfront', assetTransferMethod: 'tollguard-stacks-' + q.mode + '-v1',
      tollguard: {
        version: 1, mode: q.mode, terms: q, Q, ...(signature ? {signature} : {}),
        sponsorship: {mode: q.sponsorship, sponsorPrincipal: q.sponsor},
      },
    },
  }
}

// Compare to a locally authorized quote, never to a quote extracted from the same 402.
export function checkOffer(message: unknown, resourceUrl: string, q: Quote, now: number, signature?: string) {
  if (!Number.isSafeInteger(now) || now < q.issued || now >= q.expires) throw Error('QUOTE_EXPIRED')
  const expected = {x402Version: 2, resource: {url: resourceUrl}, accepts: [paymentOption(q, signature)]}
  if (!isDeepStrictEqual(message, expected)) throw Error('BINDING_MISMATCH')
}
