import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {explainBuyerError} from '../packages/sdk/src/buyer-errors.ts'
import {page as demo} from '../apps/demo/page.mjs'
import sandbox from '../apps/sandbox/worker.mjs'
import policy from '../infra/sandbox/public.json' with {type:'json'}

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const html=read('apps/dashboard/public/index.html')
const css=read('apps/dashboard/public/style.css')
const js=read('apps/dashboard/public/app.js')
const amplify=read('infra/amplify-api/public/index.html')
const readme=read('apps/dashboard/README.md')
const codes=[...read('packages/sdk/src/buyer-errors.ts').matchAll(/^  ([A-Z_]+):\['/gm)].map(m=>m[1])
const ids=['version','inspect','notice','metrics','mode','rows','detail','contracts']

// Obsidian & Signal, as defined by the landing tokens: palette, 12/14/16/24/40 px, square corners, no glow.
const palette=new Set(['0e0f11','16171a','222428','27282b','72757c','ffffff','f4f3f0','dedad4','8a8d93','fc6432','131416','b8380e','3dd68c','ff6b7e'])
const sizes=new Set(['12px','14px','16px','24px','40px'])
const spanish=/[áéíóúñ¿¡]|\b(el|la|los|las|del|de|que|una|para|con|sin|por|compra|pago|pagos|consulta|consultar|ver|entrega|comercio|prueba)\b/i

function brand(name,style){
  assert.ok(style.trim(),name+' has a stylesheet')
  const vars=Object.fromEntries([...style.matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)].map(m=>[m[1],m[2].trim()]))
  const value=v=>v.trim().replace(/^var\(--([\w-]+)\)$/,(all,key)=>vars[key]??all)
  for(const [,hex] of style.matchAll(/#([0-9a-f]{3,8})\b/gi))assert.ok(palette.has(hex.toLowerCase()),name+' uses #'+hex)
  for(const [,v] of style.matchAll(/font-size\s*:\s*([^;}]+)/g))assert.ok(sizes.has(value(v)),name+' font-size '+v)
  for(const [,v] of style.matchAll(/(?<![\w-])font\s*:\s*([^;}]+)/g))assert.equal(v.trim(),'inherit',name+' font shorthand')
  for(const [,v] of style.matchAll(/border-radius\s*:\s*([^;}]+)/g))assert.equal(value(v),'0',name+' border-radius')
  assert.doesNotMatch(style,/gradient\(|box-shadow|text-shadow|text-transform|rotate\(|transition|animation|@import|url\(|rgba?\(|hsla?\(/,name)
  // Text on the signal orange is always ink; empty pseudo-elements (the Gate Rule) carry no text.
  for(const [,selector,body] of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
    const background=/background(?:-color)?\s*:\s*([^;]+)/.exec(body)?.[1]
    if(!background||value(background).toLowerCase()!=='#fc6432'||/content\s*:\s*''/.test(body))continue
    assert.equal(value(/(?:^|;)\s*color\s*:\s*([^;]+)/.exec(body)?.[1]??'').toLowerCase(),'#131416',name+' text on signal: '+selector.trim())
  }
}
function english(name,markup){
  assert.match(markup,/^<!doctype html>\s*<html lang="en">/i,name)
  const page=markup.replace(/<style>[\s\S]*?<\/style>/g,' ')
  const attributes=[...page.matchAll(/\s(?:aria-label|title|alt|content)="([^"]*)"/g)].map(m=>m[1])
  assert.doesNotMatch([page.replace(/<[^>]*>/g,' '),...attributes].join(' '),spanish,name)
}

// Runs the dashboard script against a minimal DOM, so its English output can be read back.
function dashboard(responses,protocol='http:'){
  const created=[]
  const make=tag=>({tag,children:[],dataset:{},attributes:{},className:'',textContent:'',
    append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},
    setAttribute(key,value){this.attributes[key]=String(value)},click(){this.clicked=true}})
  const dom=Object.fromEntries(ids.map(id=>[id,make(id)]))
  dom.mode.value=''
  const calls=[]
  vm.runInNewContext('"use strict";'+js,{
    document:{getElementById:id=>dom[id],createElement:tag=>{const n=make(tag);created.push(n);return n}},
    location:{protocol},URL:{createObjectURL:()=>'blob:tollguard',revokeObjectURL(){}},
    Blob:class{constructor(parts){this.parts=parts}},setTimeout(){},
    fetch:async(url,init)=>{
      calls.push([url,JSON.parse(JSON.stringify(init??null))])
      const next=responses.shift()
      if(next instanceof Error)throw next
      return next
    },
  })
  return {dom,created,calls}
}
const reply=(status,body,headers={})=>({status,ok:status>=200&&status<300,headers:{get:key=>headers[key]??null},json:async()=>body})
const text=n=>(n.textContent??'')+n.children.map(text).join('')
const tree=n=>[n,...n.children.flatMap(tree)]
const pressed=dom=>dom.rows.children.map(b=>b.attributes['aria-pressed'])
const settlement=dom=>tree(dom.detail).find(n=>n.tag==='dd'&&/^(Confirmed|Failed|Reconciling|Pending|Incident)$/.test(n.textContent))
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const deferred=()=>{let settle;const promise=new Promise((resolve,reject)=>{settle={resolve,reject}});return {promise,...settle}}
const ledger=[
  {mode:'strict',sponsorship:'byos',payId:'a'.repeat(64),txId:'b'.repeat(64),observed:2,required:2,amount:125,block:3800000,
    fee:4321,utc:'2026-12-20T10:11:12.000Z',network:'stacks:2147483648',settlement:'confirmed',delivery:'served'},
  {mode:'standard',sponsorship:'managed',payId:'c'.repeat(64),txId:'d'.repeat(64),observed:3,required:2,amount:125,block:3800001,
    fee:1000,utc:'2026-12-20T11:12:13.000Z',network:'stacks:2147483648',settlement:'confirmed',delivery:'served'},
]
const evidence={version:'0.1.3',rows:ledger,guard:'ST1.replay-guard',writer:'ST1.settlement-v1'}

test('M1 UI · dashboard keeps the literals that build.mjs and server.mjs rely on',()=>{
  for(const tag of ['<link rel="stylesheet" href="style.css">','<script type="module" src="app.js"></script>'])
    assert.equal(html.split(tag).length,2,tag)
  assert.equal(js.split("await (await fetch('./demo.json')).json()").length,2)
  for(const id of ids)assert.equal(html.split(' id="'+id+'"').length,2,id)
  assert.equal(html.match(/<script/g).length,1)
  assert.equal(html.match(/<link/g).length,1)
})

test('M1 UI · dashboard is English and follows Obsidian & Signal',()=>{
  english('dashboard',html)
  brand('dashboard',css)
  assert.doesNotMatch(html,/<svg|<img|<style|\sstyle="|https?:/)
  assert.doesNotMatch(js,/[áéíóúñ¿¡]|es-CL|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\.style\b|issue\.(message|guidance)/)
  assert.match(js,/toLocaleString\('en-US'\)/)
  const label=/<button id="inspect">([^<]+)<\/button>/.exec(html)?.[1]
  assert.ok(label,'inspect button label')
  assert.ok(readme.includes('**'+label+'**'),'the dashboard README names the inspect button')
  assert.doesNotMatch(readme,/[áéíóúñ¿¡]/)
})

test('M1 UI · dashboard renders the pilot ledger in English with en-US numbers',async()=>{
  const {dom,created,calls}=dashboard([reply(200,evidence)])
  await flush()
  assert.deepEqual(calls,[['./demo.json',null]])
  assert.equal(text(dom.version),'v0.1.3')
  assert.match(text(dom.metrics),/250 sats/)
  assert.match(text(dom.metrics),/5,321 µSTX/)
  assert.match(text(dom.metrics),/2 of 2/)
  assert.match(text(dom.detail),/3,800,000/)
  assert.doesNotMatch(ids.map(id=>text(dom[id])).join(' '),spanish)
  assert.equal(dom.rows.children.length,2)
  assert.deepEqual(pressed(dom),['true','false'])
  assert.equal(settlement(dom).className,'good')
  assert.equal(dom.contracts.children.length,2)
  const save=tree(dom.detail).find(n=>n.tag==='button')
  save.onclick()
  const download=created.at(-1)
  assert.equal(download.download,'tollguard-aaaaaaaa.json')
  assert.ok(download.clicked)
  dom.mode.value='Standard'
  dom.mode.onchange()
  assert.equal(dom.rows.children.length,1)
  assert.equal(dom.rows.children[0].dataset.id,'c'.repeat(64))
  assert.deepEqual(pressed(dom),['true'])
})

test('M1 UI · every buyer error code and action has its own English guidance',async()=>{
  assert.ok(codes.length>=80&&codes.includes('UNKNOWN_ERROR'))
  const {dom,calls}=dashboard([reply(200,evidence),...codes.map(code=>reply(422,{error:code,issue:explainBuyerError(code)}))])
  await flush()
  const shown=new Set()
  for(const code of codes){
    const issue=explainBuyerError(code)
    assert.equal(issue.code,code)
    await dom.inspect.onclick()
    const [message,label]=dom.detail.children
    assert.equal(text(label),code)
    assert.doesNotMatch(text(message),spanish,code)
    assert.ok(!text(message).includes(issue.message)&&!text(message).includes(issue.guidance),code)
    assert.equal(text(dom.notice),'Inspection unavailable')
    shown.add(text(message))
  }
  assert.equal(shown.size,codes.length)
  assert.deepEqual(calls.at(-1),['./inspect',{method:'POST',headers:{'X-Tollguard-Dashboard':'1'},credentials:'omit',redirect:'error',cache:'no-store'}])
})

test('M1 UI · each buyer action has its own English next step',async()=>{
  const actions=[...new Set(codes.map(code=>explainBuyerError(code).action))]
  assert.equal(actions.length,7)
  const base=explainBuyerError('UNKNOWN_ERROR')
  const {dom}=dashboard([reply(200,evidence),...actions.map(action=>reply(422,{error:base.code,issue:{...base,action}}))])
  await flush()
  const steps=new Set()
  for(const action of actions){
    await dom.inspect.onclick()
    const message=text(dom.detail.children[0])
    assert.doesNotMatch(message,spanish,action)
    steps.add(message)
  }
  assert.equal(steps.size,actions.length)
})

test('M1 UI · a late inspection result never overwrites a newer selection',async()=>{
  const late=deferred(),failure=deferred()
  const {dom}=dashboard([reply(200,evidence),late.promise,failure.promise])
  await flush()
  const settles=[()=>late.resolve(reply(200,{...ledger[0],payId:'9'.repeat(64)})),()=>failure.reject(new Error('offline'))]
  for(const settle of settles){
    const click=dom.inspect.onclick()
    await flush()
    assert.match(text(dom.detail),/Checking the purchase status/)
    dom.rows.children[1].onclick()
    settle()
    await click
    assert.match(text(dom.detail),/^Settlement detail/)
    assert.match(text(dom.notice),/^Pilot ledger/)
    assert.deepEqual(pressed(dom),['false','true'])
  }
})

test('M1 UI · unexpected status values render as plain text',async()=>{
  const odd={...ledger[0],payId:'8'.repeat(64),mode:'toString',sponsorship:'hasOwnProperty',settlement:'constructor',delivery:'__proto__'}
  const {dom}=dashboard([reply(200,evidence),reply(200,odd)])
  await flush()
  await dom.inspect.onclick()
  const shown=text(dom.detail)
  assert.doesNotMatch(shown,/function|\[object|undefined/)
  for(const value of ['toString · hasOwnProperty','constructor','__proto__'])assert.ok(shown.includes(value),value)
})

test('M1 UI · private inspection, throttling, denial and fallbacks stay in English',async()=>{
  const pending={...ledger[1],payId:'e'.repeat(64),settlement:'reconciling',delivery:'reserved'}
  const denied={mode:'standard',sponsorship:'managed',payId:'f'.repeat(64),amount:125,observed:0,required:2,settlement:'failed',
    delivery:'ungranted',incident:false,broadcast:false,issue:explainBuyerError('PAYER_INSUFFICIENT_SBTC')}
  const {dom,calls}=dashboard([reply(200,evidence),reply(200,pending),
    reply(429,{error:'RATE_LIMITED',issue:explainBuyerError('RATE_LIMITED')},{'Retry-After':'3'}),
    reply(200,denied),reply(404,{error:'DEMO'}),reply(422,{error:'STATUS_UNAVAILABLE'}),new Error('offline')])
  await flush()
  const seen=[],tones=[],presses=[]
  for(let i=0;i<6;i++){
    await dom.inspect.onclick()
    seen.push(text(dom.notice)+' | '+text(dom.detail))
    tones.push(settlement(dom)?.className)
    presses.push(pressed(dom))
  }
  assert.equal(tones[0],'warn')
  assert.equal(tones[2],'bad')
  assert.deepEqual(presses[0],['false','false'])
  assert.match(seen[0],/^Private SDK inspection/)
  assert.match(seen[0],/My purchase/)
  assert.match(seen[0],/Reconciling/)
  assert.match(seen[0],/without submitting a new payment/)
  assert.match(seen[1],/^Inspection unavailable/)
  assert.match(seen[1],/Wait at least 3 seconds/)
  assert.match(seen[2],/Rejected before broadcast/)
  assert.match(seen[2],/PAYER_INSUFFICIENT_SBTC/)
  assert.match(seen[3],/open the local dashboard connected to your agent SDK/)
  assert.match(seen[4],/Unable to check the purchase status/)
  assert.match(seen[5],/Unable to check the purchase status/)
  for(const line of seen)assert.doesNotMatch(line,spanish)
  assert.equal(calls.length,7)
  const offline=dashboard([reply(200,evidence)],'file:')
  await flush()
  await offline.dom.inspect.onclick()
  assert.match(text(offline.dom.detail),/open the local dashboard/)
  assert.equal(offline.calls.length,1)
  const broken=dashboard([new Error('offline')])
  await flush()
  assert.equal(text(broken.dom.notice),'Unable to load the pilot evidence.')
})

test('M1 UI · demo, sandbox and Amplify pages are static English Obsidian & Signal pages',async()=>{
  const r=await sandbox.fetch(new Request(policy.origin+'/',{headers:{accept:'text/html,application/xhtml+xml,*/*;q=0.8'}}),{})
  assert.match(r.headers.get('content-type')??'',/^text\/html/)
  const pages={demo,amplify,sandbox:await r.text()}
  for(const [name,markup] of Object.entries(pages)){
    english(name,markup)
    brand(name,/<style>([\s\S]*?)<\/style>/.exec(markup)?.[1]??'')
    assert.doesNotMatch(markup,/<script|<svg|<img|<link|\sstyle="|@import/,name)
    for(const [,url] of markup.matchAll(/(https?:\/\/[^"\s<]*)/g))assert.match(url,/^https:\/\/(app\.)?tollguard\.dev\/?$/,name+' links '+url)
  }
  assert.match(demo,/href="\/agent-pass"/)
  assert.match(pages.sandbox,/href="\/v1\/sandbox"/)
  assert.match(amplify,/<meta name="robots" content="noindex">/)
  assert.match(amplify,/href="https:\/\/app\.tollguard\.dev\/"/)
})
