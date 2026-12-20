import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { randomBytes, hash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const docker = (...args) => execFileSync('docker', ['compose', ...args], {stdio:'inherit'})
function secret(name) {
  const path = '.secrets/' + name
  try {
    writeFileSync(path, randomBytes(32).toString('hex'), {flag:'wx', mode:0o600})
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  const value = readFileSync(path, 'utf8')
  if (!/^[0-9a-f]{64}$/.test(value)) throw Error('Invalid local secret')
  return value
}

function sql(input) {
  execFileSync('docker', ['compose','exec','-T','postgres','psql','-X','-q','-U','postgres',
    '-d','tollguard_test','-v','ON_ERROR_STOP=1'], {input, stdio:['pipe','inherit','inherit']})
}

mkdirSync('.secrets', {recursive:true,mode:0o700})
secret('pg-admin')
const password = secret('pg-app')
const worker = secret('pg-worker')
secret('sponsorship-key')
docker('up','-d','--wait','postgres')
sql(`
BEGIN;
SELECT pg_advisory_xact_lock(884201);
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='tollguard_app') THEN
    CREATE ROLE tollguard_app LOGIN PASSWORD '${password}';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='tollguard_worker') THEN
    CREATE ROLE tollguard_worker LOGIN PASSWORD '${worker}';
  END IF;
END $$;
REVOKE ALL ON DATABASE tollguard_test FROM PUBLIC;
GRANT CONNECT ON DATABASE tollguard_test TO tollguard_app, tollguard_worker;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, checksum text NOT NULL);
COMMIT;`)

const dir = 'packages/storage/migrations'
for (const file of readdirSync(dir).sort()) {
  if (!/^\d+_[a-z_]+\.sql$/.test(file)) throw Error('Invalid migration name')
  const body = readFileSync(dir + '/' + file, 'utf8')
  const digest = hash('sha256',body)
  sql(`BEGIN;
SELECT pg_advisory_xact_lock(884201);
DO $$ BEGIN
  IF EXISTS (SELECT FROM migrations WHERE name='${file}' AND checksum <> '${digest}') THEN
    RAISE EXCEPTION 'Changed migration ${file}';
  END IF;
END $$;
SELECT NOT EXISTS (SELECT FROM migrations WHERE name='${file}') AS pending \\gset
\\if :pending
${body}
INSERT INTO migrations VALUES ('${file}', '${digest}');
\\endif
COMMIT;`)
  console.log('Verified', file)
}
