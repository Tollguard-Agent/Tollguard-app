// Obsidian & Signal (landing tokens). Served with default-src 'none'; style-src 'unsafe-inline': no fonts, images or scripts.
export const page=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent Pass · Tollguard testnet</title>
<style>
*{box-sizing:border-box;border-radius:0}
:root{color-scheme:dark;--base:#0e0f11;--surface:#16171a;--hairline:#27282b;--headline:#ffffff;--text:#f4f3f0;--stone:#dedad4;--muted:#8a8d93;--signal:#fc6432;--ink:#131416;
--sans:'IBM Plex Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;--mono:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
body{margin:0;background:var(--base);color:var(--text);font-family:var(--sans);font-size:16px;line-height:24px}
h1,p{margin:0}
header,main,footer{width:min(1200px,100% - 32px);margin-inline:auto}
header,footer,.row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px}
header{min-height:72px;border-bottom:1px solid var(--hairline)}
.mark{display:flex;align-items:center;gap:12px;color:var(--headline);font-weight:600}
.mark::before{content:'';width:2px;height:20px;background:var(--signal)}
.label,.network,code,.cta,footer{font-family:var(--mono);font-weight:500;font-size:12px;line-height:16px;letter-spacing:.12em}
.network{display:flex;align-items:center;gap:8px;padding:4px 12px;border:1px solid var(--hairline);color:var(--stone)}
.network::before{content:'';width:6px;height:6px;background:var(--signal)}
.label{color:var(--signal)}
main{display:grid;grid-template-columns:5fr 7fr;gap:64px;align-items:center;padding:96px 0}
h1{margin:16px 0 24px;color:var(--headline);font-size:40px;line-height:44px;font-weight:600;letter-spacing:-.03em}
p{max-width:440px;color:var(--stone)}
p+p{margin-top:16px}
.cta{display:inline-flex;align-items:center;min-height:44px;margin-top:32px;padding:12px 24px;background:var(--signal);color:var(--ink);text-decoration:none}
.cta:hover{background:var(--text)}
a:focus-visible{outline:2px solid var(--signal);outline-offset:2px}
.pass{padding:32px;border:1px solid var(--hairline);border-left:2px solid var(--signal);background:var(--surface)}
.pass .row{padding:16px 0;border-top:1px solid var(--hairline)}
.pass .row:first-child{padding-top:0;border-top:0}
code{color:var(--stone)}
.pass .row code:first-child{color:var(--muted)}
.price{display:flex;align-items:baseline;gap:12px;padding:24px 0;border-top:1px solid var(--hairline)}
.price b{color:var(--headline);font-size:40px;line-height:44px;font-weight:600;letter-spacing:-.03em}
footer{min-height:72px;border-top:1px solid var(--hairline);color:var(--muted)}
footer a{color:var(--signal);text-decoration:none}
footer a:hover{text-decoration:underline;text-underline-offset:4px}
@media (max-width:740px){main{grid-template-columns:1fr;gap:48px;padding:48px 0}.pass{padding:24px}}
</style>
<header><span class="mark">Tollguard</span><span class="network">STACKS TESTNET</span></header>
<main><section><div class="label">REFERENCE MERCHANT // x402</div><h1>Agent Pass</h1>
<p>An agent buys a digital pass with testnet sBTC. After two confirmations, the merchant delivers a unique pass identifier as JSON.</p>
<p>Purchases are reserved for the pilot agent. You can check the price without connecting a wallet or making a payment.</p>
<a class="cta" href="/agent-pass">CHECK THE PRICE · HTTP 402 →</a></section>
<article class="pass" aria-label="Agent Pass terms"><div class="row"><code>AGENT PASS</code><code>01 / 01</code></div>
<div class="price"><b>125</b><code>sats · sBTC</code></div>
<div class="row"><code>MODE</code><code>standard</code></div>
<div class="row"><code>CONFIRMATIONS</code><code>2</code></div>
<div class="row"><code>ENDPOINT</code><code>GET /agent-pass</code></div>
<div class="row"><code>PROTOCOL</code><code>x402 v2</code></div></article></main>
<footer><span>Managed sponsorship · No monetary value</span><a href="https://tollguard.dev">Tollguard ↗</a></footer></html>`
