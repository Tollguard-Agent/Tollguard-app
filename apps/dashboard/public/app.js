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
  pending:'Pendiente',submitted:'Enviado',included:'Incluido',confirmed:'Confirmado',failed:'Fallido',
  reconciling:'En conciliación',served:'Entregado',reserved:'Reservado',uncertain:'Incierta',ungranted:'Sin entrega'}
const short=id=>id.slice(0,8)+'…'+id.slice(-6)
const fmt=n=>Number(n).toLocaleString('es-CL')
const demo='Historial del piloto · 20 dic 2026 UTC · Las cifras corresponden a las cuatro compras de prueba.'
function detail(row,privateView=false){
  const box=el('detail'),head=node('div','','bar'),fields=node('dl','')
  head.append(node('h2',privateView?'Mi compra':'Detalle del pago'))
  const save=node('button','Exportar JSON')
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
  line('Pay ID',short(row.payId)).title=row.payId
  line('Ruta',names[row.mode]+' · '+names[row.sponsorship])
  line('Importe',row.amount+' sats')
  line('Liquidación',row.incident?'Incidente':names[row.settlement],!row.incident&&row.settlement==='confirmed'?'good':'warn')
  line('Confirmaciones',row.observed+' observadas · mínimo '+row.required)
  line('Recurso',names[row.delivery])
  if(row.fee) line('Comisión',fmt(row.fee)+' µSTX')
  if(row.block) line('Bloque',fmt(row.block))
  box.replaceChildren(head,fields)
  if(row.broadcast===false)line('Transmisión','Rechazada antes de transmitir')
  if(row.issue)box.append(node('p',row.issue.message+' '+row.issue.guidance,'warn'),node('code',row.issue.code))
  else if(row.settlement==='reconciling')box.append(node('p','Se está verificando la cadena. Consulta de nuevo esta compra sin repetir el pago.'))
  if(row.txId)box.append(explorer('0x'+row.txId.replace(/^0x/,''),'Ver transacción'))
  for(const b of el('rows').children)b.setAttribute('aria-pressed',String(!privateView&&b.dataset.id===row.payId))
}
async function start(){
  const {rows,version,guard,writer}=await (await fetch('./demo.json')).json()
  el('version').textContent='v'+version
  const total=key=>fmt(rows.reduce((s,r)=>s+Number(r[key]),0))
  for(const [label,value,unit] of [['Cobrado',total('amount'),'sats'],['Comisiones',total('fee'),'µSTX'],['Entregas únicas',rows.filter(r=>r.delivery==='served').length,'de '+rows.length]]){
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
    const visible=rows.filter(r=>!el('mode').value||names[r.mode]===el('mode').value)
    el('rows').replaceChildren()
    for(const row of visible){
      const b=node('button','','row'),title=node('div',names[row.mode]+' · '+names[row.sponsorship])
      b.dataset.id=row.payId
      title.append(node('small',row.utc.slice(11,19)+' UTC'))
      const amount=node('div',row.amount+' sats')
      amount.append(node('small','✓ '+names[row.delivery],'good'))
      b.append(node('i',row.mode==='strict'?'G1':'ST'),title,amount)
      b.onclick=()=>show(row)
      el('rows').append(b)
    }
    show(visible[0])
  }
  el('mode').onchange=filter
  filter()
  const messages={DEMO:'Para consultar una compra privada, abre el panel local conectado al SDK de tu agente.',
    UNKNOWN_OPERATION:'Compra desconocida o sin acceso.',PROOF_EXPIRED:'La prueba de compra expiró.',
    NO_STATUS_PROOF:'La operación no tiene prueba de estado.',STATUS_MISMATCH:'El estado no coincide con la compra.'}
  el('inspect').onclick=async()=>{
    const token=++generation
    el('detail').replaceChildren(node('p','Consultando la compra…'))
    try{
      if(location.protocol==='file:')throw Error('DEMO')
      const r=await fetch('./inspect',{method:'POST',headers:{'X-Tollguard-Dashboard':'1'},credentials:'omit',redirect:'error',cache:'no-store'})
      if(r.status===404||r.status===405)throw Error('DEMO')
      const row=await r.json()
      if(token!==generation)return
      if(!r.ok && row.issue){
        const retry=Number(r.headers.get('Retry-After'))
        el('notice').textContent='Consulta no disponible'
        el('detail').replaceChildren(node('p',row.issue.message+' '+row.issue.guidance),
          node('code',row.issue.code))
        if(retry>0)el('detail').append(node('p','Espera al menos '+retry+' segundos.'))
        return
      }
      if(!r.ok)throw Error(row.error)
      el('notice').textContent='Consulta privada del SDK · Los totales del piloto se mantienen separados.'
      detail(row,true)
    }catch(e){
      if(token!==generation)return
      el('notice').textContent='Consulta no disponible'
      el('detail').replaceChildren(node('p',Object.hasOwn(messages,e.message)?messages[e.message]:'No se pudo consultar el estado. Revisa la conexión.'))
    }
  }
}
start().catch(()=>{el('notice').textContent='No se pudieron cargar las evidencias.'})
