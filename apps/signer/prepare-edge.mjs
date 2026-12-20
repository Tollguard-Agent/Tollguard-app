// M09 managed. Only public wallet material and a separate queue encryption key go to the API.
import {randomBytes} from 'node:crypto'
import {join} from 'node:path'
import {writeFileSync,renameSync} from 'node:fs'
import {privateKeyToPublic,getAddressFromPublicKey} from '@stacks/transactions'
import {root,read} from './m09.mjs'
const local=join(root,'m09'),dir=join(root,'edge-production')
const plan=JSON.parse(read(local,'plan.json'))
const {payer:PAYER,managed:WALLET,payee:PAYEE}=plan.addresses
const PUBLIC_KEY=privateKeyToPublic(read(local,'payer.key'))
if(getAddressFromPublicKey(PUBLIC_KEY,'testnet')!==PAYER)throw Error('PAYER_MISMATCH')
for(const role of ['api','observer','sponsor']){
 const name=role+'.json',env=JSON.parse(read(dir,name))
 if(env.OPERATOR!==plan.operatorId||env.MERCHANT!==plan.merchantId||env.PILOT||
  env.BACKEND!=='https://tollguard-api.backend.amplify.app')throw Error('INVALID_STAGE')
 Object.assign(env,{PAYER,PAYEE,WALLET})
 if(role==='sponsor')env.PUBLIC_KEY=PUBLIC_KEY
 if(role==='api')env.VAULT??=randomBytes(32).toString('hex')
 const file=join(dir,name)
 writeFileSync(file+'.tmp',JSON.stringify(env),{flag:'wx',mode:0o600})
 renameSync(file+'.tmp',file)
}
