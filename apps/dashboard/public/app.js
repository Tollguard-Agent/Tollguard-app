const el=id=>document.getElementById(id)
function node(tag,text,cls=''){
  const n=document.createElement(tag)
  n.textContent=text
  n.className=cls
  return n
}
function explorer(id,text){
  const a=node('a',text+' ↗')
  a.href='https://explorer.hiro.so/txid/'+encodeURIComponent(id)+'?chain=testnet'
  a.target='_blank'
  a.rel='noopener noreferrer'
  return a
}
const names={standard:'Standard',strict:'Strict',managed:'Managed',byos:'BYOS',
  pending:'Pending',submitted:'Submitted',included:'Included',confirmed:'Confirmed',failed:'Failed',
  reconciling:'Reconciling',served:'Served',reserved:'Reserved',uncertain:'Uncertain',ungranted:'Not delivered'}
const name=key=>Object.hasOwn(names,key)?names[key]:String(key??'—')
// English copy of the buyer catalog in packages/sdk/src/buyer-errors.ts, keyed by issue.code and issue.action.
// The server JSON keeps the SDK text; the page shows only this local copy, never remote text.
const guidance={
  inspect:'Check the status again with the same identifier. Do not start another payment.',
  support:'Keep the journal and contact the merchant with the payment ID. Do not pay again.',
  wallet:'Review the wallet and its pending operations before authorizing any change.',
  sponsor:'Contact the sponsorship operator. Do not switch sponsors automatically.',
  policy:'Check the policy and the limits agreed with the merchant before continuing.',
  store:'Keep the original journal. Check its permissions, key and configuration without recreating it.',
  stop:'Stop the operation. Do not request the resource or pay again.',
}
const issues={
  PAYER_INSUFFICIENT_SBTC:'The buyer does not have enough sBTC available. STX does not count toward the price.',
  PAYER_NONCE_MISMATCH:'The wallet sequence number does not match the network.',
  PAYER_DAILY_LIMIT:'The wallet reached its daily purchase limit.',
  INVALID_NONCE:'The wallet returned an invalid sequence number.',
  NONCE_UNAVAILABLE:'The wallet sequence number could not be read.',
  WALLET_UNSUPPORTED:'The wallet must be able to sign only the origin of a sponsored payment.',
  WALLET_MISMATCH:'The wallet signature does not match the authorized operation.',
  SIGNATURE_UNCERTAIN:'It could not be confirmed whether the wallet signed.',
  AUTHORIZATION_REQUIRED:'The purchase still requires authorization from the buyer.',
  SPONSOR_INSUFFICIENT_STX:'The sponsor does not have enough STX for the fee.',
  SPONSOR_BUDGET_EXCEEDED:'The fee exceeds the budget available to the sponsor.',
  SPONSOR_UNAVAILABLE:'The sponsorship service is unavailable.',
  SPONSOR_BUSY:'The sponsor is processing another operation.',
  SPONSOR_POLICY:'The purchase does not meet the sponsor policy.',
  SPONSOR_DENIED:'The sponsor rejected the operation without giving a reason.',
  SPONSOR_NONCE_CONFLICT:'The sponsor sequence number is in conflict.',
  SIGNING_INTERRUPTED:'Signing by the sponsor was interrupted.',
  FEE_CHANGED:'The fee changed from the initial estimate.',
  FEE_OUT_OF_RANGE:'The estimated fee is outside the allowed range.',
  LIMIT_EXCEEDED:'The price exceeds the maximum the buyer authorized.',
  SANDBOX_PAUSED:'Payments are paused in the sandbox.',
  QUOTE_ONLY:'The merchant only allows price quotes.',
  QUOTE_EXPIRED:'The quote expired.',
  OFFER_REQUIRED:'The merchant did not return the expected HTTP 402 payment offer.',
  INVALID_OFFER:'The offer could not be validated.',
  BINDING_MISMATCH:'The offer does not match the purchase or the expected recipient.',
  UNSUPPORTED_SPONSORSHIP:'The sponsor or the sponsorship mode is not authorized.',
  DEPLOYMENT_MISMATCH:'The settlement contract does not match the authorized one.',
  STRICT_MARGIN:'The block expiry is outside the safe margin.',
  STRICT_UNAVAILABLE:'Strict settlement is unavailable.',
  INVALID_CONFIG:'The client configuration is invalid.',
  INVALID_REQUEST:'Check the route and the positive limit in sats.',
  INVALID_TARGET:'The target URL is invalid.',
  UNTRUSTED_RESOURCE:'The resource is not authorized.',
  AMBIGUOUS_TARGET:'The resource address is ambiguous.',
  OVERLAPPING_ROUTES:'Payment routes overlap.',
  INVALID_OPERATION:'The operation identifier must be 1 to 256 characters long.',
  HEADERS_TOO_LARGE:'The payment exceeds the allowed header size.',
  RATE_LIMITED:'The request limit was reached. Wait as long as the server indicates.',
  DEPENDENCY_UNAVAILABLE:'A required service is unavailable.',
  STATUS_UNAVAILABLE:'The payment status could not be checked.',
  SUBMISSION_UNCERTAIN:'Receipt of the payment could not be confirmed.',
  SETTLEMENT_UNCERTAIN:'The settlement could not be confirmed.',
  RECOVERY_REQUIRED:'The operation was interrupted and needs to be verified.',
  INVALID_RETRY_AFTER:'The server sent an invalid wait time.',
  INVALID_RECEIPT:'The receipt does not prove the expected payment.',
  INVALID_CONTINUATION:'The follow-up response does not belong to this purchase.',
  UNEXPECTED_REDIRECT:'An unexpected redirect was blocked.',
  STATUS_MISMATCH:'The status received is invalid or belongs to another purchase.',
  DELIVERY_CONFLICT:'The server rejected the request because of a conflict.',
  DELIVERY_UNCERTAIN:'The resource may already have been delivered.',
  PAYMENT_REPLAY:'The server refused to reuse the payment.',
  ALREADY_DELIVERED:'The local journal already recorded the delivery.',
  PROOF_EXPIRED:'The temporary proof for checking the status has expired.',
  NO_STATUS_PROOF:'There is no proof available to check this purchase.',
  UNKNOWN_OPERATION:'The operation was not found for this buyer and merchant.',
  OPERATION_CONFLICT:'The identifier is already linked to another request.',
  INVALID_STORE_CONFIG:'Check the absolute path, the agent identifier and the 32-byte key.',
  UNSAFE_STORE:'The journal must be private. Check the ACL on Windows or 0600 permissions on POSIX.',
  STORE_UNAVAILABLE:'The journal is closed or unavailable.',
  STORE_UNREADABLE:'The purchase journal could not be opened or authenticated.',
  PAYMENT_IN_PROGRESS:'The server is already processing this payment.',
  PROOF_REPLAY:'The request proof was already used.',
  PURCHASE_CONFLICT:'The purchase conflicts with another request.',
  NONCE_REPLAY:'The server detected a repeated request number.',
  INVALID_PAYMENT:'The server could not validate the payment.',
  INVALID_PROOF:'The server could not validate the request proof.',
  INVALID_ORIGIN:'The server does not recognize the requested origin.',
  INVALID_KEY:'The server rejected the request key.',
  SANDBOX_UNAVAILABLE:'The sandbox is temporarily unavailable.',
  BROADCAST_DISABLED:'The operator has disabled payment broadcasting.',
  INVALID_AMOUNT:'The amount must be positive and the fee cannot be negative.',
  GATEWAY_UNAVAILABLE:'The merchant could not reach the payment service.',
  POLICY_MISMATCH:'The operator offer does not match the merchant policy.',
  INVALID_ROUTE:'The payment route has invalid parameters.',
  INVALID_MODE:'The settlement mode is unavailable.',
  INVALID_BACKEND:'The connection to the facilitator is misconfigured.',
  INVALID_RESERVATION:'The delivery reservation could not be validated.',
  RESOURCE_FAILED:'The merchant could not generate the resource.',
  INVALID_QUOTE:'The offer terms are invalid.',
  DUPLICATE_ID:'An offer with this identifier already exists.',
  UNKNOWN_ID:'The service does not recognize the payment identifier.',
  REPLAY:'The payment was already recorded.',
  EXPIRED:'The payment window has ended.',
  UNKNOWN_ERROR:'The reason could not be determined.',
}
const pick=(map,key,fallback)=>Object.hasOwn(map,key)?map[key]:map[fallback]
const explain=issue=>pick(issues,issue.code,'UNKNOWN_ERROR')+' '+pick(guidance,issue.action,'support')
const short=id=>id.slice(0,8)+'…'+id.slice(-6)
const fmt=n=>Number(n).toLocaleString('en-US')
const demo='Pilot ledger · 20 Dec 2026 UTC · The figures cover the four verified testnet purchases.'
function detail(row,privateView=false){
  const box=el('detail'),head=node('div','','bar'),fields=node('dl','')
  head.append(node('h2',privateView?'My purchase':'Settlement detail'))
  const save=node('button','EXPORT JSON')
  save.onclick=()=>{
    const a=node('a','')
    a.href=URL.createObjectURL(new Blob([JSON.stringify({source:privateView?'sdk':'demo',...row},null,2)],{type:'application/json'}))
    a.download='tollguard-'+row.payId.slice(0,8)+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }
  head.append(save)
  const line=(label,value,cls='')=>{
    const d=node('div',''),dd=node('dd',value,cls)
    d.append(node('dt',label),dd)
    fields.append(d)
    return dd
  }
  const tone=row.incident||row.settlement==='failed'?'bad':row.settlement==='confirmed'?'good':'warn'
  line('PAY ID',short(row.payId)).title=row.payId
  line('ROUTE',name(row.mode)+' · '+name(row.sponsorship))
  line('AMOUNT',row.amount+' sats')
  line('SETTLEMENT',row.incident?'Incident':name(row.settlement),tone)
  line('CONFIRMATIONS',row.observed+' observed · '+row.required+' required')
  line('DELIVERY',name(row.delivery))
  if(row.fee) line('SPONSOR FEE',fmt(row.fee)+' µSTX')
  if(row.block) line('BLOCK',fmt(row.block))
  box.replaceChildren(head,fields)
  if(row.broadcast===false)line('BROADCAST','Rejected before broadcast')
  if(row.issue)box.append(node('p',explain(row.issue),'warn'),node('code',row.issue.code))
  else if(row.settlement==='reconciling')box.append(node('p','Chain verification is in progress. Check the status again without submitting a new payment.'))
  if(row.txId)box.append(explorer('0x'+row.txId.replace(/^0x/,''),'View on Hiro Explorer'))
  for(const b of el('rows').children)b.setAttribute('aria-pressed',String(!privateView&&b.dataset.id===row.payId))
}
async function start(){
  const {rows,version,guard,writer}=await (await fetch('./demo.json')).json()
  el('version').textContent='v'+version
  const total=key=>fmt(rows.reduce((s,r)=>s+Number(r[key]),0))
  for(const [label,value,unit] of [['SETTLED',total('amount'),'sats'],['SPONSOR FEES',total('fee'),'µSTX'],['1:1 DELIVERIES',rows.filter(r=>r.delivery==='served').length,'of '+rows.length]]){
    const card=node('article',''),v=node('strong',value+' ')
    v.append(node('small',unit))
    card.append(node('span',label),v)
    el('metrics').append(card)
  }
  for(const [id,title] of [[guard,'Replay Guard G1'],[writer,'Settlement V1']]){
    const link=explorer(id,title)
    link.append(node('code',id))
    el('contracts').append(link)
  }
  let generation=0
  function show(row){
    generation++
    el('notice').textContent=demo
    detail(row)
  }
  function filter(){
    const visible=rows.filter(r=>!el('mode').value||name(r.mode)===el('mode').value)
    el('rows').replaceChildren()
    for(const row of visible){
      const b=node('button','','row'),title=node('div',name(row.mode)+' · '+name(row.sponsorship))
      b.dataset.id=row.payId
      title.append(node('small',row.utc.slice(11,19)+' UTC'))
      const amount=node('div',row.amount+' sats')
      amount.append(node('small','✓ '+name(row.delivery),'good'))
      b.append(node('span',row.mode==='strict'?'G1':'ST','badge'),title,amount)
      b.onclick=()=>show(row)
      el('rows').append(b)
    }
    show(visible[0])
  }
  el('mode').onchange=filter
  filter()
  const messages={DEMO:'To inspect a private purchase, open the local dashboard connected to your agent SDK.',
    UNKNOWN_OPERATION:'Purchase not found, or this agent has no access to it.',PROOF_EXPIRED:'The purchase status proof has expired.',
    NO_STATUS_PROOF:'This operation has no stored status proof.',STATUS_MISMATCH:'The status does not match the purchase.'}
  el('inspect').onclick=async()=>{
    const token=++generation
    el('detail').replaceChildren(node('p','Checking the purchase status…'))
    try{
      if(location.protocol==='file:')throw Error('DEMO')
      const r=await fetch('./inspect',{method:'POST',headers:{'X-Tollguard-Dashboard':'1'},credentials:'omit',redirect:'error',cache:'no-store'})
      if(r.status===404||r.status===405)throw Error('DEMO')
      const row=await r.json()
      if(token!==generation)return
      if(!r.ok && row.issue){
        const retry=Number(r.headers.get('Retry-After'))
        el('notice').textContent='Inspection unavailable'
        el('detail').replaceChildren(node('p',explain(row.issue)),node('code',row.issue.code))
        if(retry>0)el('detail').append(node('p','Wait at least '+retry+' seconds.'))
        return
      }
      if(!r.ok)throw Error(row.error)
      el('notice').textContent='Private SDK inspection · Pilot totals stay separate.'
      detail(row,true)
    }catch(e){
      if(token!==generation)return
      el('notice').textContent='Inspection unavailable'
      el('detail').replaceChildren(node('p',Object.hasOwn(messages,e.message)?messages[e.message]:'Unable to check the purchase status. Check the connection.'))
    }
  }
}
start().catch(()=>{el('notice').textContent='Unable to load the pilot evidence.'})
