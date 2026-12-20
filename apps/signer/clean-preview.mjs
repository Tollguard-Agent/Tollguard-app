// Local test operator only. This dedicated preview tenant holds synthetic payments exclusively.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {OPERATOR,MERCHANT,AUTH_HASH,BACKEND}=JSON.parse(readFileSync('.secrets/edge-preview/api.json'))
for(const s of [OPERATOR,MERCHANT,AUTH_HASH])assert.match(s,/^[0-9a-f]{64}$/)
assert.match(BACKEND,/^https:\/\/[a-z0-9-]+--tollguard-api\.backend\.amplify\.app$/)
const profile=['--profile','tollguard-dev','--region','us-east-2']
const branch=execFileSync('aws',['amplifygen3','branch','get','--name','infra-amplify-testnet',
 '--app','tollguard-api','--env','preview','--query','BranchArn','--output','text',...profile],{encoding:'utf8'}).trim()
assert.match(branch,/^arn:aws:amplifygen3:us-east-2:[0-9]{12}:app\/tollguard-api\/environment\/preview\/branch\/infra-amplify-testnet$/)
const sql=`BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog;
CREATE TEMP TABLE fixtures ON COMMIT DROP AS SELECT pay_id FROM offers
 WHERE operator_id='${OPERATOR}' AND merchant_id='${MERCHANT}' AND issued_by='${AUTH_HASH}' AND resource='m09-standard';
DELETE FROM deliveries WHERE pay_id IN (SELECT pay_id FROM fixtures);
DELETE FROM sponsor_attempts WHERE pay_id IN (SELECT pay_id FROM fixtures);
DELETE FROM offers WHERE pay_id IN (SELECT pay_id FROM fixtures);
COMMIT;`
execFileSync('aws',['amplifygen3','db','query',sql,'--branch-arn',branch,'--psql','psql',...profile],{stdio:'pipe'})
console.log('Removed synthetic purchases in isolated preview tenant')
