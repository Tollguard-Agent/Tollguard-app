import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { remoteAuthority,testnetNode } from '@tollguard/sponsorship'
import { queue,workerDatabase } from '@tollguard/storage'
import { worker,type Route } from './index.js'

const config=JSON.parse(readFileSync(process.env.TOLLGUARD_WORKER_CONFIG || '.secrets/worker.json','utf8'))
if (process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST!=='yes') throw Error('BROADCAST_DISABLED')
const targets=new Set<string>()
const routes:Route[]=config.routes.map((r:Omit<Route,'authority'> & {
  endpoint:string,ca:string,cert:string,key:string
})=>{
  const id=[r.mode,r.operatorId,r.sponsor].join(':')
  if (targets.has(id) || !['managed','byos'].includes(r.mode)) throw Error('INVALID_ROUTE')
  targets.add(id)
  return {...r,authority:remoteAuthority(r.endpoint,{
    ca:readFileSync(r.ca),cert:readFileSync(r.cert),key:readFileSync(r.key),
  })}
})
if (!routes.length) throw Error('NO_ROUTES')
const db=workerDatabase(readFileSync('.secrets/pg-worker','utf8'))
const run=worker({routes,jobs:queue(db),chain:testnetNode(config.node,true),
  key:Buffer.from(readFileSync('.secrets/sponsorship-key','utf8'),'hex')})
let stop=false
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{stop=true})
try {
  while (!stop) {
    if (!await run()) await sleep(1000)
  }
} finally { await db.end() }
