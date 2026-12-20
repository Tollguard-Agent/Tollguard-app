import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { remoteAuthority,testnetNode } from '@tollguard/sponsorship'
import { queue,serviceDatabase,sponsorshipKey } from '@tollguard/storage'
import { worker,type Route } from './index.js'

const args=process.argv.slice(2)
const reconcile=args[0]==='--reconcile'
if (args.length && (!reconcile || args.length!==2 || !/^[a-f0-9]{64}$/.test(args[1])))
  throw Error('INVALID_RECONCILIATION_ARGUMENT')
const config=JSON.parse(readFileSync(process.env.TOLLGUARD_WORKER_CONFIG || '.secrets/worker.json','utf8'))
if (!reconcile && process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST!=='yes') throw Error('BROADCAST_DISABLED')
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
const db=serviceDatabase('worker')
const jobs=queue(db)
const run=worker({routes,jobs,chain:testnetNode(config.node,!reconcile),
  key:sponsorshipKey()})
let stop=false
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{stop=true})
try {
  if (reconcile) {
    const claimed=await run(args[1],true)
    const result=await jobs.status(args[1])
    if (!result) throw Error('ATTEMPT_NOT_FOUND')
    console.log(JSON.stringify({claimed,broadcast:false,...result}))
    if (!['spent','denied'].includes(result.state)) process.exitCode=2
  } else while (!stop) {
    if (!await run()) await sleep(1000)
  }
} finally { await db.end() }
