import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { observations, workerDatabase } from '@tollguard/storage'
import { observer,hiro } from './observer.js'

const node=hiro(process.env.TOLLGUARD_TESTNET_NODE??'')
const db=workerDatabase(readFileSync('.secrets/pg-worker','utf8'))
const store=observations(db)
const poll=observer(store,node)
let stop=false
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{stop=true})
try {
  while (!stop) {
    try {
      const due=await store.due()
      for (let i=0;i<due.length && !stop;i+=4)
        await Promise.all(due.slice(i,i+4).map(row=>poll(row.pay_id)))
    } catch { console.error('OBSERVER_POLL_FAILED') }
    if (!stop) await sleep(2000)
  }
} finally { await db.end() }
