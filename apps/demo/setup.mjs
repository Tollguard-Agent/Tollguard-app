import {execFileSync} from 'node:child_process'
import {hash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {root,read} from '../signer/m09.mjs'
import {demo} from '../worker/cloudflare/pilot.mjs'
const dir=join(root,'edge-production')
const {operatorId:o,merchantId:m,credential,payee,sponsor}=JSON.parse(read(dir,'merchant.json'))
if(![o,m,credential].every(v=>/^[0-9a-f]{64}$/.test(v))||![payee,sponsor].every(v=>/^S[TN][A-Z0-9]{20,40}$/.test(v)))throw Error('INVALID_SCOPE')
const aws=args=>execFileSync('aws',['amplifygen3',...args,'--profile','tollguard-dev','--region','us-east-2'],{encoding:'utf8',stdio:'pipe'}).trim()
const branch=aws(['branch','get','--name','production','--app','tollguard-api','--env','production','--query','BranchArn','--output','text'])
if(!/^arn:aws:amplifygen3:us-east-2:[0-9]{12}:app\/tollguard-api\/environment\/production\/branch\/production$/.test(branch))throw Error('WRONG_STAGE')
const request=hash('sha256','GET\n'+demo.url)
const sql=`BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog;
INSERT INTO resource_policies
 SELECT operator_id,merchant_id,'agent-pass',1,'${request}',payee,sponsor,sponsorship,amount,depth,true,NULL
 FROM resource_policies WHERE operator_id='${o}' AND merchant_id='${m}' AND resource='m09-standard'
 AND version=1 AND active AND amount=125 AND depth=2 AND payee='${payee}' AND sponsor='${sponsor}' AND sponsorship='managed' AND strict_deployment IS NULL
 ON CONFLICT DO NOTHING;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM resource_policies WHERE operator_id='${o}' AND merchant_id='${m}' AND resource='agent-pass'
 AND request_hash='${request}' AND version=1 AND active AND amount=125 AND depth=2 AND payee='${payee}' AND sponsor='${sponsor}' AND sponsorship='managed' AND strict_deployment IS NULL)
 THEN RAISE EXCEPTION 'MISSING_POLICY'; END IF; END $$; COMMIT;`
if(!aws(['db','query',sql,'--branch-arn',branch,'--psql','psql']).includes('COMMIT'))throw Error('POLICY_FAILED')
writeFileSync(join(dir,'demo.json'),JSON.stringify({OPERATOR:o,MERCHANT:m,CREDENTIAL:credential}),{mode:0o600})
console.log('Demo policy verified')
