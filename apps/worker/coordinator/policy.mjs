import {hash} from 'node:crypto'
import {commitment} from '@tollguard/protocol'
export function validate(q,p){
 if(q.operatorId!==p.operatorId||q.merchantId!==p.merchantId||q.payee!==p.payee||
  q.sponsor!==p.sponsor||q.payer===p.sponsor||q.payer===q.payee||q.sponsorship!=='managed'||
  q.mode!=='standard'||q.settlement!==null||q.amount!=='125'||q.depth!==2||q.subjectHash!==null||
  q.expires!==q.issued+120||q.requestHash!==hash('sha256','GET\n'+p.origin+p.path)||
  q.resourceHash!==hash('sha256','agent-pass:1'))throw Error('POLICY_MISMATCH')
 return commitment(q)
}
