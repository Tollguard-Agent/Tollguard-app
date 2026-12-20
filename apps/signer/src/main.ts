import { readFileSync } from 'node:fs'
import { amount,testnetNode } from '@tollguard/sponsorship'
import { openAuthority,signerServer } from './index.js'

// This executable belongs to the wallet owner and never handles broadcasting.
const config=JSON.parse(readFileSync(process.env.TOLLGUARD_SIGNER_CONFIG || '.secrets/signer.json','utf8'))
const policy={...config.policy,maxFee:amount(config.policy.maxFee),daily:amount(config.policy.daily)}
if (!['managed','byos'].includes(policy.mode) || !/^[0-9a-f]{64}$/.test(policy.operatorId) ||
    !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(config.clientFingerprint))
  throw Error('INVALID_SIGNER_POLICY')
const authority=openAuthority({
  policy,file:config.journal,create:process.argv.includes('--initialize'),
  key:Buffer.from(readFileSync(config.journalKeyFile,'utf8').trim(),'hex'),
  privateKey:readFileSync(config.walletKeyFile,'utf8').trim(),
  chain:testnetNode(config.node),
})
const server=signerServer(authority,{
  ca:readFileSync(config.clientCA),cert:readFileSync(config.cert),key:readFileSync(config.key),
},config.clientFingerprint)
server.listen(config.port,config.host??'127.0.0.1',()=>console.log('Sponsor signer ready'))
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>authority.close()))
