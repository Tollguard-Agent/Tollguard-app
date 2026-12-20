export const paymentHeader = 'Payment-Signature'

export function paymentHeaders(existing = '') {
  const vary = [...existing.split(','),paymentHeader,'Tollguard-Purchase-Id','Tollguard-Resume',
    'Tollguard-Payer','Tollguard-Delivery-Key','Tollguard-Merchant','Tollguard-Operation',
    'Authorization','Cookie'].map(v => v.trim()).filter(Boolean)
    .filter((v,i,all)=>all.findIndex(name=>name.toLowerCase()===v.toLowerCase())===i)
  return { 'Cache-Control': 'private, no-store', Vary: vary.includes('*')?'*':vary.join(', ') }
}

export function preflight(input: {
  amount: bigint; payerSats: bigint; sponsorMicroStx: bigint; feeMicroStx: bigint
}) {
  if (input.amount <= 0n || input.feeMicroStx < 0n) throw new Error('INVALID_AMOUNT')
  if (input.payerSats < input.amount) throw new Error('PAYER_INSUFFICIENT_SBTC')
  if (input.sponsorMicroStx < input.feeMicroStx) throw new Error('SPONSOR_INSUFFICIENT_STX')
}

export type Quote = Readonly<{
  payId: string; resource: string; payee: string; amount: bigint; asset: string; expiresAt: number
}>
export type Receipt = Quote & { txId: string; confirmations: number }
export type Status = {
  state: 'issued' | 'confirming' | 'confirmed' | 'expired'
  confirmations: number
  required: number
  txId?: string
}

// Local simulation only. A trusted verifier must derive the receipt from the chain.
// Never pass client-supplied payment claims directly to claim().
export class LocalLedger {
  private entries = new Map<string, { quote: Quote; status: Status }>()
  private transactions = new Set<string>()

  issue(q: Quote, required = 1) {
    if (!q.payId || !q.resource || !q.asset || !q.payee || q.amount <= 0n ||
        !Number.isSafeInteger(q.expiresAt) || q.expiresAt <= Date.now() ||
        !Number.isSafeInteger(required) || required < 1) throw new Error('INVALID_QUOTE')
    if (this.entries.has(q.payId)) throw new Error('DUPLICATE_ID')
    this.entries.set(q.payId, { quote: { ...q }, status: { state: 'issued', confirmations: 0, required } })
  }

  status(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    const { status, quote } = entry
    if (status.state !== 'confirmed' && Date.now() >= quote.expiresAt) status.state = 'expired'
    return { ...status }
  }

  claim(receipt: Receipt) {
    const entry = this.entries.get(receipt.payId)
    if (!entry) throw new Error('UNKNOWN_ID')
    const { quote, status } = entry
    if (status.state === 'confirmed') throw new Error('REPLAY')
    if (this.status(receipt.payId)?.state === 'expired') throw new Error('EXPIRED')
    for (const field of ['resource', 'asset', 'amount', 'payee', 'expiresAt'] as const) {
      if (quote[field] !== receipt[field]) throw new Error('BINDING_MISMATCH')
    }
    if (!receipt.txId || !Number.isSafeInteger(receipt.confirmations) || receipt.confirmations < 0)
      throw new Error('INVALID_RECEIPT')
    if (status.txId !== receipt.txId) {
      if (status.txId || this.transactions.has(receipt.txId)) throw new Error('REPLAY')
      this.transactions.add(receipt.txId)
      status.txId = receipt.txId
    }
    status.confirmations = receipt.confirmations
    const ready = receipt.confirmations >= status.required
    status.state = ready ? 'confirmed' : 'confirming'
    return ready
  }
}
export { deliverPayment, deliverPayment as deliverStandard } from './delivery.js'
export * from './merchant.js'
