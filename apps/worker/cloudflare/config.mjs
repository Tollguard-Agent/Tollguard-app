import {writeFileSync} from 'node:fs'
for(const preview of [false,true]){
 const suffix=preview?'preview':'live',prefix=preview?'tg-preview-':'tollguard-testnet-edge-'
 for(const role of ['api','sponsor','observer']){
  const conf={name:prefix+role,main:preview?'../../'+(role==='api'?'api':'signer')+'/'+role+'-preview.mjs':role==='api'?'api-entry.mjs':role+'-live.mjs',
    compatibility_date:'2026-10-01',compatibility_flags:['nodejs_compat'],workers_dev:false,preview_urls:false,
    ...(role==='api'?{services:['sponsor','observer'].map(r=>({binding:r.toUpperCase(),service:prefix+r})),
    ...(!preview?{routes:[{pattern:'api.tollguard.dev',custom_domain:true}]}:{})}:{})}
  writeFileSync(new URL(role+'-'+suffix+'.jsonc',import.meta.url),JSON.stringify(conf,null,2)+'\n')
 }
}
