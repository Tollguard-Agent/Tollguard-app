import {hash,randomBytes} from 'node:crypto'
import {unsignedPayment} from '@tollguard-stacks/protocol'
export const resource='m09-standard',origin='https://merchant.example',url=origin+'/'+resource
export const demo={origin:'https://demo.tollguard.dev',resource:'agent-pass',url:'https://demo.tollguard.dev/agent-pass'}
export const local={origin,resource,url}
export const policy=q=>q.requestHash===hash('sha256','GET\n'+demo.url)?demo:local
export function terms(env,payer,purchaseId,deliveryHash,{url,resource}=local){
 const issued=Math.floor(Date.now()/1000)-1
 return {operatorId:env.OPERATOR,merchantId:env.MERCHANT,payId:randomBytes(32).toString('hex'),purchaseId,payer,deliveryHash,
  requestHash:hash('sha256','GET\n'+url),resourceHash:hash('sha256',resource+':1'),subjectHash:null,
  payee:env.PAYEE,sponsor:env.WALLET,sponsorship:'managed',amount:'125',depth:2,issued,expires:issued+120,mode:'standard',settlement:null}
}
export function validate(q,env){
 const {resource,url}=policy(q)
 if(q.payer!==env.PAYER||q.payee!==env.PAYEE||q.sponsor!==env.WALLET||q.operatorId!==env.OPERATOR||
 q.merchantId!==env.MERCHANT||q.mode!=='standard'||q.amount!=='125'||q.depth!==2||q.sponsorship!=='managed'||
 q.requestHash!==hash('sha256','GET\n'+url)||q.resourceHash!==hash('sha256',resource+':1')||q.settlement!==null)
  throw Error('POLICY_MISMATCH')
}
export async function funds(chain,env,q,expected){
 validate(q,env)
 const [payer,sponsor]=await Promise.all([chain.payer(q.payer),chain.sponsor(q.sponsor)])
 if(payer.available<125n)throw Error('PAYER_INSUFFICIENT_SBTC')
 if(payer.busy||expected!==undefined&&String(payer.nonce)!==expected)throw Error('PAYER_NONCE_CONFLICT')
 if(sponsor.busy)throw Error('SPONSOR_NONCE_CONFLICT')
 const tx=await unsignedPayment(q,env.PUBLIC_KEY,payer.nonce)
 const fee=await chain.estimate(tx.serialize())
 if(fee<=0n||fee>10000n)throw Error('FEE_OUT_OF_RANGE')
 if(sponsor.available<fee)throw Error('SPONSOR_INSUFFICIENT_STX')
 return {fee:String(fee),payerNonce:String(payer.nonce),sponsorNonce:String(sponsor.nonce),
  sats:String(payer.available),microStx:String(sponsor.available)}
}
export const transport=(url,init)=>fetch(url,{...init,redirect:'manual',headers:{...init.headers,'user-agent':'Tollguard/1.0',accept:'application/json'}})
export async function invoke(binding,path,body){
 const r=await binding.fetch('https://internal/'+path,{method:'POST',body:JSON.stringify(body)})
 const data=await r.json()
 if(!r.ok)throw Error(data.error||'SERVICE_UNAVAILABLE')
 return data
}
