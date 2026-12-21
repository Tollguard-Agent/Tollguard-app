import { createCipheriv, createDecipheriv, createSecretKey, hash, randomBytes } from 'node:crypto'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Quote } from '@tollguard-stacks/protocol'

type Base = { url: string, maxSats: string, payer: string, merchant: string, operator: string }
type Draft = Base & { purchaseId: string, secret: string }
type Authorized = Draft & { quote: Quote, signature?: string, nonce: string }
export type Purchase =
  | Draft & { phase: 'draft' }
  | Authorized & { phase: 'signing' }
  | Authorized & { phase: 'submitted' | 'resuming', payment: string, nextCheck: number }
  | Base & { phase: 'closed', code: string, retained?: {secret:string, until:number, quote?:Quote} }

export type Snapshot = { revision: number, purchase: Purchase }
type Journal = {
  read(id: string): Snapshot | undefined
  save(id: string, revision: number, purchase: Purchase): Snapshot
}
export type PurchaseStore = { close(): void }
const journals = new WeakMap<PurchaseStore, Journal>()
export function journal(store: PurchaseStore) {
  const active = journals.get(store)
  if (!active) throw Error('STORE_UNAVAILABLE')
  return active
}

export class ConcurrentUpdate extends Error {}

// One private file per application/agent. Provision explicitly, never recreate a
// missing journal on restart. The 32-byte wrapping key is supplied out of band.
export function openPurchaseStore(options: {
  path: string, key: Uint8Array, agentId: string, create?: boolean
}): PurchaseStore {
  const {path, key, agentId, create} = options
  if (!isAbsolute(path) || !agentId || key.byteLength !== 32) throw Error('INVALID_STORE_CONFIG')
  if (create) closeSync(openSync(path, 'wx', 0o600))
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) ||
      (process.getuid && stat.uid !== process.getuid())) throw Error('UNSAFE_STORE')
  const wrappingKey = createSecretKey(key)
  const db = new DatabaseSync(path)
  const address = (id: string) => hash('sha256', JSON.stringify(['tollguard-v1',agentId,id]))
  function seal(id: string, revision: number, value: unknown) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', wrappingKey, iv)
    cipher.setAAD(Buffer.from(id + ':' + revision))
    const body = Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()])
    return Buffer.concat([iv,cipher.getAuthTag(),body])
  }
  function read(id: string): Snapshot | undefined {
    return readAddress(address(id))
  }
  function readAddress(name:string): Snapshot | undefined {
    const row = db.prepare('SELECT revision, data FROM purchases WHERE id=?').get(name)
    if (!row) return
    const revision = Number(row.revision)
    const bytes = Buffer.from(row.data as Uint8Array)
    const decipher = createDecipheriv('aes-256-gcm',wrappingKey,bytes.subarray(0,12))
    decipher.setAAD(Buffer.from(name + ':' + revision))
    decipher.setAuthTag(bytes.subarray(12,28))
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()])
    const parsed = JSON.parse(plain.toString())
    if (parsed.version !== 1) throw Error('UNKNOWN_STORE_VERSION')
    return {revision,purchase:parsed.purchase}
  }
  function save(id: string, revision: number, purchase: Purchase) {
    const name = address(id)
    const data = seal(name,revision+1,{version:1,purchase})
    const until = purchase.phase === 'closed' ? purchase.retained?.until ?? null : null
    const result = revision === 0
      ? db.prepare('INSERT INTO purchases VALUES (?,1,?,?) ON CONFLICT(id) DO NOTHING').run(name,data,until)
      : db.prepare('UPDATE purchases SET data=?, erase_at=?, revision=revision+1 WHERE id=? AND revision=?')
          .run(data,until,name,revision)
    if (result.changes !== 1) throw new ConcurrentUpdate()
    // Confirm that the next process can decrypt the committed record before any side effect.
    const saved = read(id)
    if (saved?.revision !== revision+1) throw new ConcurrentUpdate()
    return saved
  }
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;')
    if (create) {
      db.exec('CREATE TABLE purchases (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, data BLOB NOT NULL, erase_at INTEGER) STRICT')
      db.exec('PRAGMA user_version=1')
      save('',0,{phase:'closed',code:'STORE_V1',merchant:'',operator:'',url:'',payer:'',maxSats:''})
    }
    if (db.prepare('PRAGMA user_version').get()?.user_version !== 1) throw Error('UNKNOWN_STORE_VERSION')
    const marker = read('')?.purchase
    if (marker?.phase !== 'closed' || marker.code !== 'STORE_V1') throw Error('INVALID_STORE')
  } catch {
    db.close()
    throw Error('STORE_UNREADABLE')
  }
  // Clean up terminal secrets on reopen. Keep a permanent encrypted tombstone.
  // Active or uncertain purchases never expire merely because their quote did.
  try {
    const expired = db.prepare('SELECT id, revision FROM purchases WHERE erase_at <= ?').all(Date.now())
    for (const row of expired) {
      const name = String(row.id)
      const record = readAddress(name)
      if (record?.purchase.phase === 'closed' && record.purchase.retained) {
        const {retained, ...tombstone} = record.purchase
        db.prepare('UPDATE purchases SET revision=?,data=?,erase_at=NULL WHERE id=? AND revision=?')
          .run(record.revision+1,seal(name,record.revision+1,{version:1,purchase:tombstone}),name,record.revision)
      }
    }
  } catch {
    db.close()
    throw Error('STORE_UNREADABLE')
  }
  const handle: PurchaseStore = { close() { if (journals.delete(handle)) db.close() } }
  journals.set(handle,{read,save})
  return handle
}
