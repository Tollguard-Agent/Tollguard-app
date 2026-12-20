import { createServer, request } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { headerSize, verifyGet } from '../dist/index.js'

async function listen(t, handler) {
  const server = createServer({maxHeaderSize: 12288}, handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  return server.address().port
}

// Simulate a TLS terminator forwarding the exact original request target on loopback.
export async function relay(t, url, headers, expectedHash) {
  const external = new URL(url)
  let measured
  const origin = await listen(t, async (req, res) => {
    try {
      measured = headerSize(req.headers)
      await verifyGet(external.origin + req.url, 'pay', req.headers, expectedHash, async () => true)
      res.writeHead(204).end()
    } catch {
      res.writeHead(400).end()
    }
  })
  const proxy = await listen(t, (req, res) => {
    const upstream = request({hostname:'127.0.0.1', port:origin, path:req.url, headers:req.headers}, response => {
      res.writeHead(response.statusCode)
      response.pipe(res)
    })
    upstream.on('error', () => res.writeHead(502).end())
    upstream.end()
  })
  const target = 'http://127.0.0.1:' + proxy + external.pathname + external.search
  const send = h => fetch(target, {headers:h, signal:AbortSignal.timeout(3000)})
  assert.equal((await send(headers)).status, 204)
  t.diagnostic('proxied HTTP fields ' + measured + ' bytes')
  assert.equal((await send({...headers, 'x-padding':'a'.repeat(12288)})).status, 431)
}
