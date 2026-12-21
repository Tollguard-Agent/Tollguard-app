import { consumptionKey,issuerProof } from './strict.js'
import { Cl,AuthType, deserializeTransaction, isSingleSig, nextVerification } from '@stacks/transactions'
import { commitment, testnet, verifyPaymentBytes, type Quote } from '@tollguard-stacks/protocol'

export type PaymentTarget = {
  terms:Quote, digest:string, txId:string, payerNonce:string, sponsorNonce:string, fee:string
}

// Reconstruct the signed transfer or settle call without access to signing keys.
export async function verifySettlement(target:PaymentTarget, raw:unknown, receipt:any) {
  const {terms:q,txId}=target
  if (commitment(q)!==target.digest ||
      typeof raw!=='string' || !/^0x(?:[a-f0-9]{2}){1,6144}$/.test(raw)) throw Error('INVALID_PAYMENT')
  const bytes=Buffer.from(raw.slice(2),'hex')
  const tx=deserializeTransaction(bytes)
  const sc=tx.auth.spendingCondition
  if (tx.auth.authType!==AuthType.Sponsored || !isSingleSig(sc) ||
      tx.auth.sponsorSpendingCondition.fee!==BigInt(target.fee)) throw Error('INVALID_PAYMENT')
  const {pubKey}=nextVerification(tx.verifyBegin(),AuthType.Standard,sc.fee,sc.nonce,sc.keyEncoding,sc.signature.data)
  const checked=await verifyPaymentBytes(bytes,q,Buffer.from(pubKey.data).toString('hex'),BigInt(target.payerNonce),
    issuerProof(q,tx),{nonce:BigInt(target.sponsorNonce),maxFee:BigInt(target.fee)})
  if (checked.txId!==txId || receipt.tx_id!=='0x'+txId || receipt.tx_type!=='contract_call' ||
      receipt.contract_call?.contract_id!==(q.settlement?.contract??testnet.token) ||
      receipt.contract_call.function_name!==(q.settlement?'settle':'transfer') ||
      receipt.sender_address!==q.payer || receipt.sponsored!==true || receipt.sponsor_address!==q.sponsor)
    throw Error('INVALID_PAYMENT')
  if (['abort_by_response','abort_by_post_condition'].includes(receipt.tx_status)) return false
  if (receipt.tx_status!=='success' || receipt.tx_result?.hex!=='0x0703' ||
      !Array.isArray(receipt.events) || receipt.event_count!==receipt.events.length) throw Error('INVALID_RESULT')
  const transfers=receipt.events.filter((event:any)=>event.event_type==='fungible_token_asset')
  const asset=transfers[0]?.asset
  if (transfers.length!==1 || asset?.asset_event_type!=='transfer' ||
      asset.asset_id!==testnet.token+'::'+testnet.asset || asset.sender!==q.payer ||
      asset.recipient!==q.payee || asset.amount!==q.amount) throw Error('INVALID_TRANSFER')
  if (q.settlement) {
    const s=q.settlement
    const logs=receipt.events.filter((e:any)=>e.event_type==='smart_contract_log' &&
      e.contract_log?.contract_id===s.guard)
    const expected=Cl.tuple({key:consumptionKey(q),consumption:Cl.tuple({
      digest:Cl.bufferFromHex(target.digest),writer:Cl.principal(s.contract),
      generation:Cl.uint(s.generation),height:Cl.uint(receipt.block_height)})})
    if (!Number.isSafeInteger(receipt.block_height) || receipt.block_height<1 ||
        receipt.block_height>=s.expiryHeight || logs.length!==1 ||
        logs[0].contract_log.topic!=='print' || logs[0].contract_log.value?.hex!=='0x'+Cl.serialize(expected) ||
        receipt.events.indexOf(logs[0])>=receipt.events.indexOf(transfers[0]))
      throw Error('INVALID_GUARD_EVENT')
  }
  return true
}

export function verifyStandard(target:PaymentTarget,raw:unknown,receipt:unknown) {
  if (target.terms.mode!=='standard') throw Error('INVALID_PAYMENT')
  return verifySettlement(target,raw,receipt)
}
