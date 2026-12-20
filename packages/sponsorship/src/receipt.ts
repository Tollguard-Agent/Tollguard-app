import { AuthType, deserializeTransaction, isSingleSig, nextVerification } from '@stacks/transactions'
import { commitment, testnet, verifyPaymentBytes, type Quote } from '@tollguard/protocol'

export type PaymentTarget = {
  terms:Quote, digest:string, txId:string, payerNonce:string, sponsorNonce:string, fee:string
}

// Reconstruct the exact signed call, including memo Q, without access to either signing key.
export async function verifyStandard(target:PaymentTarget, raw:unknown, receipt:any) {
  const {terms:q,txId}=target
  if (q.mode!=='standard' || commitment(q)!==target.digest ||
      typeof raw!=='string' || !/^0x(?:[a-f0-9]{2}){1,6144}$/.test(raw)) throw Error('INVALID_PAYMENT')
  const bytes=Buffer.from(raw.slice(2),'hex')
  const tx=deserializeTransaction(bytes)
  const sc=tx.auth.spendingCondition
  if (tx.auth.authType!==AuthType.Sponsored || !isSingleSig(sc) ||
      tx.auth.sponsorSpendingCondition.fee!==BigInt(target.fee)) throw Error('INVALID_PAYMENT')
  const {pubKey}=nextVerification(tx.verifyBegin(),AuthType.Standard,sc.fee,sc.nonce,sc.keyEncoding,sc.signature.data)
  const checked=await verifyPaymentBytes(bytes,q,Buffer.from(pubKey.data).toString('hex'),BigInt(target.payerNonce),
    undefined,{nonce:BigInt(target.sponsorNonce),maxFee:BigInt(target.fee)})
  if (checked.txId!==txId || receipt.tx_id!=='0x'+txId || receipt.tx_type!=='contract_call' ||
      receipt.contract_call?.contract_id!==testnet.token || receipt.contract_call.function_name!=='transfer' ||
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
  return true
}
