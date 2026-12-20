// Local testnet owner. Only this process opens the BYOS wallet and journal.
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { deserializeTransaction,getAddressFromPrivateKey } from '@stacks/transactions'
import { testnetNode } from '@tollguard/sponsorship'
import { openAuthority,signerServer } from './dist/index.js'
import { quoteContractFee } from './deploy-testnet.mjs'
import { candidates } from './prepare-g1.mjs'
import { root,read,check } from './m09.mjs'

process.umask(0o077)
const home=join(root,'byos-owner','m09')
check(join(root,'byos-owner'),true)
check(home,true)
const {policy,node,host,port,clientFingerprint}=JSON.parse(read(home,'signer.json'))
const [action,sponsor,attempt,payId,payer,profile='standard']=process.argv.slice(2)
const strict=profile==='strict'
if (strict) {
  const {writer,manifest}=candidates()
  if (manifest.operatorId!==policy.operatorId) throw Error('INVALID_OPERATOR')
  policy.writers=[writer]
}
const privateKey=read(home,'byos.key')
if (getAddressFromPrivateKey(privateKey,'testnet')!==sponsor || policy.mode!=='byos' ||
    node!=='https://api.testnet.hiro.so' || host!=='127.0.0.1' || port!==19444 ||
    policy.maxFee!=='10000' || policy.daily!=='10000' ||
    !['init','check','pay','observe'].includes(action)) throw Error('INVALID_BYOS_CONFIG')
const file=join(home,'journal.sqlite')
const chain=testnetNode(node,false)
if (strict) chain.estimate=async bytes=>{
  const tx=deserializeTransaction(bytes)
  if (tx.payload.functionName.content!=='settle') throw Error('INVALID_CALL')
  const estimate=await quoteContractFee(tx,BigInt(policy.maxFee))
  return BigInt(estimate.estimatedEachMicroSTX)
}
const auth=openAuthority({file,create:action==='init',privateKey,chain,
  key:Buffer.from(read(home,'byos-journal.key'),'hex'),policy:{...policy,maxFee:10000n,daily:10000n}})
if (action==='init') auth.close()
else {
  if (action!=='observe') {
    const db=new DatabaseSync(file,{readOnly:true})
    if (strict ? db.prepare("SELECT 1 FROM orders WHERE state IN ('signing','signed') LIMIT 1").get()
        : db.prepare('SELECT 1 FROM orders WHERE NOT (state=\'denied\' AND result=\'FEE_CHANGED\' AND nonce IS NULL AND txid IS NULL) LIMIT 1').get()) throw Error('JOURNAL_ALREADY_USED')
    db.close()
  }
  const api={lookup:auth.lookup,reconcile:auth.reconcile,async sign(order) {
    const q=order.terms
    if (action!=='pay' || order.id!==attempt || q.payId!==payId || q.payer!==payer ||
        q.amount!=='125' || q.mode!==profile || q.depth!==2) throw Error('ORDER_CONFLICT')
    return auth.sign(order)
  }}
  const server=signerServer(api,{key:read(home,'server.key'),cert:read(home,'server.pem'),
    ca:read(home,'client.pem')},clientFingerprint)
  server.listen(port,host,()=>process.send('ready'))
  process.once('disconnect',()=>server.close(()=>auth.close()))
}
