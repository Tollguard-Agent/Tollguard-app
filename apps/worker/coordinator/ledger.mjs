import cloud from '../../../infra/sandbox/cloud.json' with {type:'json'}

// The single settled M13 purchase shares this merchant's UTC day.
// Its sponsor nonce belongs to a different key and must never be imported.
const cutover={day:'2026-12-21',payer:'ST1NB7PTCJDB6C7MZV4FXNE717XQKF5926K7KJS4B',fee:479}

// Synchronous SQLite boundaries. No transaction spans a network request.
// Never store the private key, signed bytes or buyer authorization here.
export function ledger(storage,wallet,clock=Date.now){
 const exec=(sql,...args)=>storage.sql.exec(sql,...args)
 const first=(sql,...args)=>[...exec(sql,...args)][0]
 const day=()=>new Date(clock()).toISOString().slice(0,10)
 storage.transactionSync(()=>{
  exec('CREATE TABLE IF NOT EXISTS binding (id INTEGER PRIMARY KEY CHECK(id=1), wallet TEXT NOT NULL)')
  exec('INSERT OR IGNORE INTO binding VALUES (1,?)',wallet)
  if(first('SELECT wallet FROM binding').wallet!==wallet)throw Error('WALLET_MISMATCH')
  exec(`CREATE TABLE IF NOT EXISTS holds (
    id TEXT PRIMARY KEY,digest TEXT NOT NULL,payer TEXT NOT NULL,nonce TEXT NOT NULL,
    fee INTEGER NOT NULL CHECK(fee BETWEEN 1 AND 10000),day TEXT NOT NULL,
    phase TEXT NOT NULL CHECK(phase IN ('reserved','signing','signed','broadcasting','spent','denied')),
    tx TEXT UNIQUE)`)
  exec("CREATE UNIQUE INDEX IF NOT EXISTS single_active ON holds((1)) WHERE phase NOT IN ('spent','denied')")
  exec("CREATE UNIQUE INDEX IF NOT EXISTS nonce_once ON holds(nonce) WHERE phase<>'denied'")
  exec("CREATE INDEX IF NOT EXISTS daily ON holds(day,payer) WHERE phase<>'denied'")
 })
 const active=()=>first("SELECT * FROM holds WHERE phase NOT IN ('spent','denied')")
 const find=id=>first('SELECT * FROM holds WHERE id=?',id)
 return {
  active,find,
  reserve({id,digest,payer,fee,nonce}){
   return storage.transactionSync(()=>{
    const prior=find(id)
    if(prior){
     if(prior.digest!==digest||prior.nonce!==nonce||prior.payer!==payer||prior.fee!==fee)throw Error('ORDER_CONFLICT')
     return prior.phase==='reserved'?null:'SPONSOR_BUSY'
    }
    if(active())return 'SPONSOR_BUSY'
    if(!Number.isSafeInteger(fee)||fee<1||fee>10000)return 'SPONSOR_POLICY'
    if(!/^(0|[1-9][0-9]{0,19})$/.test(nonce)||BigInt(nonce)>0xffffffffffffffffn)return 'SPONSOR_NONCE_CONFLICT'
    // Nonces are unsigned 64-bit values. Never round through a JS Number.
    const last=first("SELECT nonce FROM holds WHERE phase='spent' ORDER BY length(nonce) DESC,nonce DESC LIMIT 1")
    if(last&&BigInt(nonce)<=BigInt(last.nonce))return 'SPONSOR_NONCE_CONFLICT'
    const today=day()
    const used=first("SELECT coalesce(sum(fee),0) fees,count(*) FILTER(WHERE payer=?) purchases FROM holds WHERE day=? AND phase<>'denied'",payer,today)
    if(wallet===cloud.sponsor&&today===cutover.day){
     used.fees+=cutover.fee
     if(payer===cutover.payer)used.purchases++
    }
    if(used.fees+fee>50000)return 'SPONSOR_BUDGET_EXCEEDED'
    if(used.purchases>=2)return 'PAYER_DAILY_LIMIT'
    exec("INSERT INTO holds VALUES(?,?,?,?,?,?,'reserved',NULL)",id,digest,payer,nonce,fee,today)
    return null
   })
  },
  transition(id,from,to,tx=null){
   storage.transactionSync(()=>{
    const row=find(id)
    if(!row||row.phase!==from||!({reserved:['signing'],signing:['signed'],signed:['broadcasting']})[from]?.includes(to))
     throw Error('STALE_PHASE')
    if(to==='signed'&&!/^[0-9a-f]{64}$/.test(tx??''))throw Error('INVALID_TX')
    if(from==='reserved'&&row.day!==day())throw Error('DAY_CHANGED')
    exec('UPDATE holds SET phase=?,tx=coalesce(tx,?) WHERE id=?',to,tx,id)
   })
  },
  finish(head){
   storage.transactionSync(()=>{
    const h=active()
    if(!h||head.attemptId!==h.id||String(h.fee)!==head.fee)throw Error('HOLD_MISMATCH')
    if(head.state==='spent'){
     if(h.phase!=='broadcasting'||!h.tx||head.txId!==h.tx||head.sponsorNonce!==h.nonce)throw Error('TX_MISMATCH')
    }else if(head.state!=='denied'||h.tx||head.txId||head.sponsorNonce!=null)throw Error('UNCERTAIN_HOLD')
    exec('UPDATE holds SET phase=? WHERE id=?',head.state,h.id)
   })
  }
 }
}
