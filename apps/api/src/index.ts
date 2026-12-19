import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { LocalLedger, paymentHeaders } from '@tollguard/sdk'

export function api(ledger = new LocalLedger()) {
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
  api().listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000/health'))
}
