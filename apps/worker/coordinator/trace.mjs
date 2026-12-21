// Never serialize the request, errors, RPC inputs or wallet material.
const stages=new Set(['issued','estimate','admitted','claimed','signing','signed','broadcasting','submitted',
 'denied','spent','review','signer_check','signer_signed','signer_denied','observed','reserved','served',
 'uncertain','replay','dependency_error','preflight_failed','admission_failed','included','confirmed','failed','reconciling'])
export const reasons=new Set(['PAYER_DAILY_LIMIT','SPONSOR_INSUFFICIENT_STX','SPONSOR_POLICY','PAYER_INSUFFICIENT_SBTC',
 'FEE_CHANGED','SPONSOR_BUSY','SPONSOR_NONCE_CONFLICT','PAYER_NONCE_MISMATCH','SPONSOR_BUDGET_EXCEEDED','QUOTE_EXPIRED',
 'SIGNING_INTERRUPTED','DEPENDENCY_UNAVAILABLE'])
export function trace(payId,stage,code,fee){
 if(typeof payId!=='string'||!/^[0-9a-f]{64}$/.test(payId)||!stages.has(stage))return
 const event={service:'sandbox',payId,stage}
 if(reasons.has(code)||['FEE_OUT_OF_RANGE','SANDBOX_PAUSED','PAYMENT_IN_PROGRESS'].includes(code))event.code=code
 if(typeof fee==='string'&&/^[1-9][0-9]{0,4}$/.test(fee))event.feeMicroStx=fee
 console.log(event)
}
