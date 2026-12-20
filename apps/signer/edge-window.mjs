// Local operator only. Explicit, short-lived write gate for this pilot, independent of the sender.
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {root,read} from './m09.mjs'
const cmd=process.argv[2]
if(process.argv.length!==3||!['check','open','close'].includes(cmd))throw Error('INVALID_COMMAND')
if(cmd==='open'&&process.env.TOLLGUARD_APPROVED_WINDOW!=='m09-standard-125')throw Error('WINDOW_DISABLED')
const {OPERATOR:o,MERCHANT:m,AUTH_HASH:h,WALLET:s,PAYEE:p}=JSON.parse(read(join(root,'edge-production'),'api.json'))
if(![o,m,h].every(x=>/^[a-f0-9]{64}$/.test(x))||![p,s].every(x=>/^S[TN][A-Z0-9]{20,40}$/.test(x)))throw Error('INVALID_SCOPE')
const profile=['--profile','tollguard-dev','--region','us-east-2']
const aws=args=>execFileSync('aws',['amplifygen3',...args,...profile],{encoding:'utf8',stdio:'pipe'}).trim()
const branch=aws(['branch','get','--name','production','--app','tollguard-api','--env','production','--query','BranchArn','--output','text'])
if(!/^arn:aws:amplifygen3:us-east-2:[0-9]{12}:app\/tollguard-api\/environment\/production\/branch\/production$/.test(branch))throw Error('WRONG_STAGE')
const scope=`operator_id='${o}' AND merchant_id='${m}' AND credential_hash='${h}'`
const open=cmd==='open'
const sql=`BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog;
SELECT pg_advisory_xact_lock(hashtextextended('${o}${m}',0));
DO $$ BEGIN
IF '${cmd}' <> 'close' AND (
 (SELECT count(DISTINCT capability) FROM workloads WHERE ${scope} AND revoked_at IS NULL
  AND expires_at>now()+interval '15 minutes' AND NOT writes_enabled)<>4
 OR NOT EXISTS(SELECT FROM access_grants WHERE ${scope} AND can_read AND NOT can_issue AND revoked_at IS NULL
   AND valid_until>now()+interval '15 minutes')
 OR NOT EXISTS(SELECT FROM resource_policies WHERE operator_id='${o}' AND merchant_id='${m}' AND resource='m09-standard'
   AND version=1 AND active AND amount=125 AND depth=2 AND sponsor='${s}' AND payee='${p}' AND sponsorship='managed' AND strict_deployment IS NULL)
 OR NOT EXISTS(SELECT FROM sponsor_routes WHERE ${scope} AND sponsor='${s}' AND mode='managed' AND NOT enabled AND max_fee=10000)
) THEN RAISE EXCEPTION 'PILOT_NOT_LOCKED'; END IF;
END $$;
${cmd==='check'?'':`
UPDATE workloads SET writes_enabled=${open} WHERE ${scope} AND revoked_at IS NULL;
UPDATE sponsor_routes SET enabled=${open} WHERE ${scope} AND sponsor='${s}' AND mode='managed' AND max_fee=10000;
UPDATE access_grants SET can_issue=${open},valid_until=${open?"now()+interval '15 minutes'":"(SELECT min(expires_at) FROM workloads WHERE "+scope+")"}
 WHERE ${scope} AND revoked_at IS NULL AND can_read;`}
COMMIT;`
try{
 const output=aws(['db','query',sql,'--branch-arn',branch,'--psql','psql'])
 if(/ERROR|EXCEPTION/i.test(output)||!output.includes('COMMIT'))throw Error()
 console.log('M09 Standard gate',cmd,'verified')
}catch{console.error('PILOT_GATE_FAILED');process.exitCode=1}
