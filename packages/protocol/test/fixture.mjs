import { testnet } from '../dist/index.js'
export const address = 'ST000000000000000000002AMW42H'
export function quote(mode, sponsorship = 'managed') {
  return {
    operatorId: '01'.repeat(32), merchantId: '02'.repeat(32), payId: '03'.repeat(32),
    purchaseId: '04'.repeat(32), deliveryHash: '05'.repeat(32), requestHash: '06'.repeat(32),
    resourceHash: '07'.repeat(32), subjectHash: null, payer: address, payee: testnet.token.split('.')[0],
    sponsor: address, amount: '125', sponsorship, depth: 2, issued: 1800000000, expires: 1800000120,
    mode, settlement: mode === 'standard' ? null : {
      contract: address + '.settlement-v1', version: 1, guard: address + '.replay-guard',
      generation: 7, issuerKeyId: '08'.repeat(32), expiryHeight: 10024,
    },
  }
}
