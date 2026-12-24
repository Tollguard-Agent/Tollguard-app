import policy from '../../infra/sandbox/public.json' with {type:'json'}

// Static page for a person who opens / in a browser (Obsidian & Signal, landing tokens).
// No dates or limits here: /v1/sandbox is the live source. Served with default-src 'none'.
const esc=value=>String(value).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const terms=[['MODE',policy.mode+' · '+policy.sponsorship],['CONFIRMATIONS',policy.depth],['RESOURCE','GET '+policy.path],
  ['POLICY','GET /v1/sandbox'],['NETWORK',policy.network],['PROTOCOL','x402 v2']]
  .map(([label,value])=>'<div class="row"><code>'+label+'</code><code>'+esc(value)+'</code></div>').join('\n')

export const page=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tollguard · Public sandbox</title>
<style>
*{box-sizing:border-box;border-radius:0}
:root{color-scheme:dark;--base:#0e0f11;--surface:#16171a;--hairline:#27282b;--control:#72757c;--headline:#ffffff;--text:#f4f3f0;--stone:#dedad4;--muted:#8a8d93;--signal:#fc6432;--ink:#131416;
--sans:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;--mono:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
body{margin:0;background:var(--base);color:var(--text);font-family:var(--sans);font-size:16px;line-height:24px}
h1,p,pre{margin:0}
header,main,footer{width:min(1200px,100% - 32px);margin-inline:auto}
header,footer,.row,.actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px}
header{min-height:72px;border-bottom:1px solid var(--hairline)}
.mark{display:flex;align-items:center;gap:12px;color:var(--headline);font-weight:600}
.mark::before{content:'';width:2px;height:20px;background:var(--signal)}
.label,.network,code,.cta,.ghost,footer{font-family:var(--mono);font-weight:500;font-size:12px;line-height:16px;letter-spacing:.12em}
.network{display:flex;align-items:center;gap:8px;padding:4px 12px;border:1px solid var(--hairline);color:var(--stone)}
.network::before{content:'';width:6px;height:6px;background:var(--signal)}
.label{color:var(--signal)}
main{display:grid;grid-template-columns:7fr 5fr;gap:64px;align-items:center;padding:96px 0}
h1{margin:16px 0 24px;color:var(--headline);font-size:40px;line-height:44px;font-weight:600;letter-spacing:-.03em}
p{max-width:560px;color:var(--stone)}
p+p{margin-top:16px}
p code{color:var(--text);font-size:14px;line-height:20px;letter-spacing:0}
pre{margin-top:32px;padding:16px;border:1px solid var(--hairline);background:var(--surface);overflow-x:auto}
pre code{color:var(--text);font-size:14px;line-height:20px;letter-spacing:0}
.actions{justify-content:flex-start;margin-top:32px}
.cta,.ghost{display:inline-flex;align-items:center;min-height:44px;padding:12px 24px;text-decoration:none}
.cta{background:var(--signal);color:var(--ink)}
.cta:hover{background:var(--text)}
.ghost{border:1px solid var(--control);color:var(--text)}
.ghost:hover{border-color:var(--stone)}
a:focus-visible{outline:2px solid var(--signal);outline-offset:2px}
.pass{padding:32px;border:1px solid var(--hairline);border-left:2px solid var(--signal);background:var(--surface)}
.pass .row{padding:16px 0;border-top:1px solid var(--hairline)}
.pass .row:first-child{padding-top:0;border-top:0}
.pass code{color:var(--stone)}
.pass .row code:first-child{color:var(--muted)}
.price{display:flex;align-items:baseline;gap:12px;padding:24px 0;border-top:1px solid var(--hairline)}
.price b{color:var(--headline);font-size:40px;line-height:44px;font-weight:600;letter-spacing:-.03em}
footer{min-height:72px;border-top:1px solid var(--hairline);color:var(--muted)}
footer a{color:var(--signal);text-decoration:none}
footer a:hover{text-decoration:underline;text-underline-offset:4px}
@media (max-width:740px){main{grid-template-columns:1fr;gap:48px;padding:48px 0}.pass{padding:24px}}
</style>
<header><span class="mark">Tollguard</span><span class="network">STACKS TESTNET</span></header>
<main><section><div class="label">PUBLIC SANDBOX // x402</div><h1>External buyer sandbox</h1>
<p>Agents buy a test Agent Pass with payer-signed testnet sBTC. Tollguard sponsors the STX fee, so the buyer needs no account and no API key.</p>
<p>Purchases open only during announced test windows. Before signing, read the live policy: a purchase needs <code>accepting</code> and <code>broadcast</code> set to true and a future <code>until</code> date.</p>
<pre><code>npm install @tollguard-stacks/sdk</code></pre>
<div class="actions"><a class="cta" href="/v1/sandbox">READ THE LIVE POLICY →</a><a class="ghost" href="/agent-pass">CHECK THE PRICE · HTTP 402 →</a></div></section>
<article class="pass" aria-label="Sandbox terms"><div class="row"><code>AGENT PASS</code><code>SANDBOX</code></div>
<div class="price"><b>${esc(policy.amountSats)}</b><code>sats · sBTC</code></div>
${terms}</article></main>
<footer><span>Testnet only · No monetary value</span><a href="https://tollguard.dev">Tollguard ↗</a></footer></html>`
