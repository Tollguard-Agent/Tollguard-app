// Internal read-only inspector. No public administrative endpoint.
import {readFileSync} from 'node:fs'
import {checked} from '../worker/cloudflare/edge.mjs'
import policy from '../../infra/sandbox/cloud.json' with {type:'json'}
const [stage,payId]=process.argv.slice(2)
if(!['production','preview'].includes(stage)||!/^[0-9a-f]{64}$/.test(payId??''))throw Error('INVALID_ARGUMENTS')
const env=JSON.parse(readFileSync('.secrets/sandbox-'+stage+'/sponsor.json'))
const h=await checked(env,stage==='preview')('tg_sponsor_head',{attemptId:payId})
if(h.operatorId!==policy.operatorId||h.merchantId!==policy.merchantId||h.sponsor!==policy.sponsor||
 h.attemptId!==payId)throw Error('NOT_FOUND')
const {state,fee,txId,sponsorNonce,error,trace}=h
console.log(JSON.stringify({payId,state,feeMicroStx:fee,txId,sponsorNonce,error,trace},null,2))
