import { createServer } from 'node:https'
import { DatabaseSync } from 'node:sqlite'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { getAddressFromPrivateKey, deserializeTransaction, sponsorTransaction } from '@stacks/transactions'
import { allowedWriter,type Deployment,amount, fingerprint, inspectOrigin, inspectSigned, preflight, vault, SponsorError,
  type Authority,type Chain,type Decision,type Order,type TLS } from '@tollguard/sponsorship'

export type WalletPolicy = {
  mode:'managed'|'byos'
  operatorId:string
  merchants:Record<string,string[]> // independently approved payees per merchant
  writers?:Deployment[]
  maxFee:bigint
  daily:bigint
}
type Options = {file:string,create?:boolean,key:Buffer,privateKey:string,chain:Chain,policy:WalletPolicy}
type Row = {digest:string, state:string, nonce:string, result:string, txid:string}

// One durable database per dedicated sponsor wallet. No broadcast capability is used here.
export function openAuthority({file,create,key,privateKey,chain,policy}:Options):Authority & {close():void} {
  const address=getAddressFromPrivateKey(privateKey,'testnet')
  const cipher=vault(key)
  if (!isAbsolute(file) || policy.maxFee<=0n || policy.daily<=0n) throw Error('INVALID_CONFIG')
  if (create) closeSync(openSync(file,'wx',0o600))
  const stat=lstatSync(file)
  if (!stat.isFile() || stat.nlink!==1 || stat.mode&0o077) throw Error('UNSAFE_JOURNAL')
  const db=new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;')
  if (create) {
    db.exec(`CREATE TABLE wallet (binding TEXT NOT NULL);
      CREATE TABLE orders(id TEXT PRIMARY KEY,digest TEXT UNIQUE,state TEXT,nonce TEXT UNIQUE,fee TEXT,
        day TEXT, result TEXT,txid TEXT UNIQUE);
      CREATE UNIQUE INDEX busy ON orders((1)) WHERE state IN ('signing','signed');`)
    db.prepare('INSERT INTO wallet VALUES (?)').run(cipher.seal('wallet',address))
  }
  const binding=db.prepare('SELECT binding FROM wallet').get()?.binding
  if (!binding || cipher.open('wallet',String(binding))!==address) throw Error('WALLET_MISMATCH')
  function atomic<T>(fn:()=>T):T {
    db.exec('BEGIN IMMEDIATE')
    try { const result=fn(); db.exec('COMMIT'); return result }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  function lookup(order:Order):Decision {
    const row=db.prepare('SELECT * FROM orders WHERE id=?').get(order.id) as Row|undefined
    if (!row) return {state:'unknown'}
    if (row.digest!==fingerprint(order)) throw Error('ATTEMPT_CONFLICT')
    if (row.state==='denied') return {state:'denied',code:row.result}
    if (row.state==='signing') return {state:'signing'}
    return {state:'signed',bytes:cipher.open(order.id,row.result),nonce:row.nonce}
  }
  function deny(order:Order,code:string):Decision {
    db.prepare("INSERT INTO orders(id,digest,state,result) VALUES (?,?,'denied',?)")
      .run(order.id,fingerprint(order),code)
    return {state:'denied',code}
  }
  const today=()=>new Date().toISOString().slice(0,10)
  return {
    close:()=>db.close(),
    lookup:async order=>lookup(order),
    async sign(order) {
      const q=order.terms
      const known=lookup(order)
      if (known.state!=='unknown') return known
      const fee=amount(order.fee)
      if (!/^[a-f0-9]{64}$/.test(order.id) || q.sponsor!==address || q.operatorId!==policy.operatorId ||
          q.sponsorship!==policy.mode || !policy.merchants[q.merchantId]?.includes(q.payee) ||
          (q.mode==='strict' && !allowedWriter(q,policy.writers??[])) ||
          fee<=0n || fee>policy.maxFee) return deny(order,'SPONSOR_POLICY')
      const origin=await inspectOrigin(q,order.origin)
      let account
      try {
        const [wallet,estimate]=await Promise.all([chain.sponsor(address),preflight(chain,q,order.origin,origin.nonce)])
        if (wallet.busy) throw new SponsorError('SPONSOR_NONCE_CONFLICT')
        if (estimate>fee) throw new SponsorError('FEE_CHANGED')
        account=wallet
      } catch (error) {
        // This failure occurred before nonce reservation. Journal a definitive refusal.
        const code=error instanceof SponsorError ? error.message : 'DEPENDENCY_UNAVAILABLE'
        return atomic(()=>lookup(order).state==='unknown'?deny(order,code):lookup(order))
      }
      const {nonce,available}=account
      if (typeof nonce!=='bigint' || nonce<0n || typeof available!=='bigint' || available<0n)
        throw Error('INVALID_ACCOUNT')
      const prior=atomic(()=>{
        const existing=lookup(order)
        if (existing.state!=='unknown') return existing
        if (q.expires*1000<=Date.now() || q.issued*1000>Date.now()) return deny(order,'QUOTE_EXPIRED')
        if (db.prepare("SELECT 1 FROM orders WHERE state IN ('signing','signed')").get())
          return deny(order,'SPONSOR_BUSY')
        if (available<fee) return deny(order,'SPONSOR_INSUFFICIENT_STX')
        const day=today()
        const spent=db.prepare("SELECT fee FROM orders WHERE day=? AND state='settled'").all(day)
          .reduce((sum,row)=>sum+BigInt(String(row.fee)),0n)
        if (spent+fee>policy.daily) return deny(order,'SPONSOR_BUDGET_EXCEEDED')
        if (db.prepare('SELECT 1 FROM orders WHERE nonce=?').get(String(nonce)))
          return deny(order,'SPONSOR_NONCE_CONFLICT')
        db.prepare("INSERT INTO orders(id,digest,state,nonce,fee,day) VALUES (?,?,'signing',?,?,?)")
          .run(order.id,fingerprint(order),String(nonce),String(fee),day)
      })
      if (prior) return prior
      // A crash after reservation leaves 'signing' for manual reconciliation, never a second signing call.
      const tx=await sponsorTransaction({transaction:deserializeTransaction(order.origin),
        sponsorPrivateKey:privateKey,sponsorNonce:nonce,fee,network:'testnet'})
      const result={state:'signed' as const,bytes:tx.serialize(),nonce:String(nonce)}
      const txid=await inspectSigned(order,result)
      const saved=db.prepare("UPDATE orders SET state='signed',result=?,txid=? WHERE id=? AND state='signing'")
        .run(cipher.seal(order.id,result.bytes),txid,order.id)
      // Never return bytes if reconciliation closed the reservation while signing.
      return saved.changes===1 ? result : lookup(order)
    },
    async reconcile(order) {
      let result=lookup(order)
      if ((result.state==='signing' || result.state==='unknown') && order.terms.expires*1000<=Date.now()) {
        if (order.terms.sponsor!==address || order.terms.operatorId!==policy.operatorId ||
            order.terms.sponsorship!==policy.mode || !/^[a-f0-9]{64}$/.test(order.id)) throw Error('ORDER_CONFLICT')
        await inspectOrigin(order.terms,order.origin)
        result=atomic(()=>{
          const current=lookup(order)
          if (current.state==='unknown') return deny(order,'QUOTE_EXPIRED')
          if (current.state==='signing') {
            // Only uncommitted signatures can be cancelled. A signed row stays reserved.
            db.prepare("UPDATE orders SET state='denied',nonce=NULL,fee=NULL,result='QUOTE_EXPIRED' WHERE id=? AND state='signing' AND txid IS NULL AND result IS NULL").run(order.id)
            return lookup(order)
          }
          return current
        })
      }
      if (result.state!=='signed') return false
      const id=await inspectSigned(order,result)
      if (await chain.observe(id)!=='included' || (await chain.sponsor(address)).nonce<=amount(result.nonce)) return false
      db.prepare("UPDATE orders SET state='settled' WHERE id=? AND state='signed'").run(order.id)
      return true
    },
  }
}

export function signerServer(authority:Authority,tls:TLS,clientFingerprint:string) {
  return createServer({...tls,requestCert:true,rejectUnauthorized:true},async (req,res)=>{
    try {
      if (req.method!=='POST' || !('getPeerCertificate' in req.socket) ||
          (req.socket as import('node:tls').TLSSocket).getPeerCertificate().fingerprint256!==clientFingerprint)
        return res.writeHead(403).end()
      let data=''
      for await (const chunk of req) {
        data+=chunk
        if (data.length>32768) return res.writeHead(413).end()
      }
      const order=JSON.parse(data)
      const action=req.url?.slice(4)
      if (req.url!=='/v1/'+action || (action!=='sign' && action!=='lookup' && action!=='reconcile'))
        return res.writeHead(404).end()
      const result=await authority[action](order)
      res.writeHead(200,{'cache-control':'private, no-store','content-type':'application/json'}).end(JSON.stringify(result))
    } catch { res.writeHead(503).end() }
  })
}
