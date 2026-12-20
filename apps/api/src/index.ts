import { strictIssuer,testnetNode,type Deployment } from '@tollguard/sponsorship'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { LocalLedger, paymentHeaders } from '@tollguard/sdk'

import { readFileSync } from 'node:fs'
import { localDatabase, repository } from '@tollguard/storage'
import { facilitator } from './facilitator.js'

export function api(ledger: LocalLedger) {
  return createServer((req, res) => {
    const reply = (code: number, body: unknown) => {
      res.writeHead(code, { ...paymentHeaders(), 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'GET') return reply(405, { error: 'METHOD_NOT_ALLOWED' })
    if (req.url === '/health') return reply(200, { service: 'tollguard', mode: 'local' })
    const id = req.url?.match(/^\/v1\/payments\/([a-zA-Z0-9_-]{1,128})$/)?.[1]
    const status = id && ledger.status(id)
    if (!status) return reply(404, { error: 'NOT_FOUND' })
    reply(200, { payId: id, ...status })
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = localDatabase(readFileSync('.secrets/pg-app','utf8'))
  await db`SELECT pay_id FROM offers LIMIT 0`
  const issuerConfig=process.env.TOLLGUARD_ISSUER_CONFIG
  const issuer=issuerConfig?strictIssuer(JSON.parse(readFileSync(issuerConfig,'utf8')).map(
    (k:{operatorId:string,keyFile:string,writers:Deployment[]})=>({
      operatorId:k.operatorId,writers:k.writers,privateKey:readFileSync(k.keyFile,'utf8').trim(),
    }))):undefined
  const admission = process.env.TOLLGUARD_TESTNET_NODE ? {
    issuer,chain:testnetNode(process.env.TOLLGUARD_TESTNET_NODE),
    key:Buffer.from(readFileSync('.secrets/sponsorship-key','utf8'),'hex'),
  } : undefined
  const server = facilitator(repository(db,admission))
  server.listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000/health'))
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close(() => void db.end()))
}
