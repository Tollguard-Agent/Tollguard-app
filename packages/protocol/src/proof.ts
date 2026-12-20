import { createPublicKey, hash, randomBytes, sign, verify, type KeyObject } from 'node:crypto'
import { httpbis } from 'http-message-signatures'

export type Headers = Record<string, string>
export type Operation = 'quote' | 'pay' | 'resume' | 'status'

const params = ['created', 'expires', 'nonce', 'alg']
const base = ['@method', '@target-uri', 'tollguard-merchant', 'tollguard-operation',
  'tollguard-purchase-id', 'tollguard-payer', 'tollguard-delivery-key']

function fields(url: string, headers: Headers, operation: Operation) {
  if (!['quote','pay','status','resume'].includes(operation)) throw Error('INVALID_OPERATION')
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || parsed.href !== url || parsed.username || parsed.password || url.includes('#'))
    throw Error('INVALID_TARGET')
  const required = [...base]
  if (operation === 'pay') required.push('payment-signature')
  if (operation === 'resume') required.push('tollguard-resume')
  if (headers['tollguard-operation'] !== operation ||
      required.slice(2).some(name => !headers[name]) ||
      Object.keys(headers).some(name => name !== name.toLowerCase() ||
        ((name.startsWith('tollguard-') || name === 'payment-signature') &&
        (!required.includes(name) || !/^[!-~]+$/.test(headers[name]) || headers[name].includes(',')))))
    throw Error('INVALID_PROOF')
  return required
}

export function headerSize(headers: Headers) {
  const bytes = Object.entries(headers).reduce((n, [k, v]) => n + Buffer.byteLength(k + ': ' + v + '\r\n'), 2)
  if (bytes > 12 * 1024) throw Error('HEADERS_TOO_LARGE')
  return bytes
}

export function deliveryHash(encoded: string) {
  const raw = Buffer.from(encoded, 'base64url')
  if (raw.length !== 32 || raw.toString('base64url') !== encoded) throw Error('INVALID_KEY')
  return hash('sha256', raw)
}

export async function signGet(url: string, operation: Operation, headers: Headers, key: KeyObject) {
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519' || headers.signature || headers['signature-input'])
    throw Error('INVALID_PROOF')
  const x = createPublicKey(key).export({format: 'jwk'}).x!
  const request = {method: 'GET', url, headers: {...headers,
    'tollguard-delivery-key': x, 'tollguard-operation': operation}}
  const created = new Date()
  const signed = await httpbis.signMessage({
    fields: fields(url, request.headers, operation), name: 'tg', params,
    paramValues: {created, expires: new Date(+created + 60000), nonce: randomBytes(16).toString('hex')},
    key: {alg: 'ed25519', sign: async data => sign(null, data, key)},
  }, request)
  const result: Headers = Object.fromEntries(Object.entries(signed.headers).map(([k, v]) => [k.toLowerCase(), v]))
  headerSize(result)
  return result
}

// Caller resolves the trusted external URL, operation and purchase before verification.
// claim must insert under a shared unique constraint in a multi-replica deployment.
export async function verifyGet(url: string, operation: Operation, headers: Headers, expectedHash: string,
  claim: (key: string, nonce: string, retainUntil: Date) => Promise<boolean>) {
  headerSize(headers)
  const requiredFields = fields(url, headers, operation)
  const x = headers['tollguard-delivery-key']
  if (deliveryHash(x) !== expectedHash || !/^tg=:[A-Za-z0-9+/]{86}==:$/.test(headers.signature))
    throw Error('INVALID_PROOF')
  const input = headers['signature-input']
  const prefix = 'tg=(' + requiredFields.map(f => '"' + f + '"').join(' ') + ')'
  const match = input?.startsWith(prefix) &&
    /^;created=(\d{10});expires=(\d{10});nonce="([0-9a-f]{32})";alg="ed25519"$/.exec(input.slice(prefix.length))
  if (!match || +match[2] - +match[1] !== 60) throw Error('INVALID_PROOF')
  const key = createPublicKey({format: 'jwk', key: {kty:'OKP', crv:'Ed25519', x}})
  const ok = await httpbis.verifyMessage({
    all: true, requiredFields, requiredParams: params, tolerance: 5, maxAge: 60,
    keyLookup: async () => ({algs: ['ed25519'], verify: async (data, sig) => verify(null, data, key, sig)}),
  }, {method: 'GET', url, headers})
  if (!ok) throw Error('INVALID_PROOF')
  if (!await claim(expectedHash, match[3], new Date((+match[2] + 6) * 1000))) throw Error('PROOF_REPLAY')
}
