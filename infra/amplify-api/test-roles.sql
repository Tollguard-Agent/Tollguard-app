-- Run only on disposable local PostgreSQL 17, from the repository root.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth."user"(id text PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
\i migrations/20261220213000_private_schema.sql
\i migrations/20261220215000_private_ledger.sql
\i migrations/20261220215100_workload_reads.sql
\i migrations/20261220220000_transactional_writes.sql
\i migrations/20261220222000_service_context.sql
\i migrations/20261221024500_sandbox.sql
\i migrations/20261221030000_sandbox_merchant.sql
\i migrations/20261221031000_sponsor_head.sql
\i migrations/20261221032000_cloud_services.sql
\i migrations/20261221033000_sandbox_week.sql
\i migrations/20261221043000_sandbox_trace.sql
SET LOCAL search_path=tollguard_private,pg_catalog;
DO $$
BEGIN
 IF has_function_privilege('anon','public.tg_sponsor_head(jsonb)','EXECUTE') OR has_function_privilege('service_role','public.tg_sponsor_head(jsonb)','EXECUTE') OR EXISTS (SELECT FROM pg_class c CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(role_name)
   WHERE c.relnamespace='tollguard_private'::regnamespace AND c.relname IN ('sandbox_rates','sandbox_routes')
   AND (NOT c.relrowsecurity OR has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE')))
 OR has_function_privilege('anon','public.tg_sandbox_gate(jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.tg_sandbox_gate(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'UNSAFE_SANDBOX_ACL'; END IF;
END $$;
INSERT INTO auth."user" VALUES ('api'),('observer'),('recovery'),('other'),('unassigned');
DO $$
DECLARE
  tenant text;
  cred text;
  pay text;
  tx text;
  wallet text;
BEGIN
  FOREACH tenant IN ARRAY ARRAY[repeat('1',64),repeat('2',64)] LOOP
    cred:=repeat('c',64);
    pay:=tenant;
    tx:=tenant;
    wallet:='ST'||tenant;
    PERFORM set_config('tg.operator',repeat('a',64),true);
    PERFORM set_config('tg.merchant',tenant,true);
    PERFORM set_config('tg.credential',cred,true);
    INSERT INTO access_grants VALUES(cred,repeat('a',64),tenant,'merchant',true,true,now()+interval '1 day',NULL);
    INSERT INTO resource_policies VALUES(repeat('a',64),tenant,'r',1,tenant,'payee',wallet,'managed',125,2,true);
    INSERT INTO offers VALUES(repeat('a',64),tenant,tenant,pay,'r',1,jsonb_build_object(
      'operatorId',repeat('a',64),'merchantId',tenant,'purchaseId',tenant,'payId',pay,
      'sponsor',wallet,'payer',wallet,'sponsorship','managed','mode','standard',
      'expires',extract(epoch from now())::bigint+600),tenant);
    INSERT INTO sponsor_routes VALUES(repeat('a',64),tenant,cred,wallet,'managed',tenant,1000,true);
    INSERT INTO sponsor_limits VALUES ('wallet',wallet,1000),('merchant',repeat('a',64)||':'||tenant,1000),
      ('delegation',repeat('a',64)||':'||tenant,1000);
    INSERT INTO sponsor_attempts(attempt_id,pay_id,fee,origin_box,payer_nonce,tx_id,state)
      VALUES(tenant,pay,100,'fixture',1,tx,'submitted');
    INSERT INTO payment_views(pay_id,tx_id,revision,settlement,observed,checked_at,cursor_data)
      VALUES(pay,tx,1,'confirmed',2,now()-interval '10 seconds','[]');
  END LOOP;
END $$;
INSERT INTO workloads SELECT id,CASE WHEN id='other' THEN 'api' ELSE id END,
  repeat('a',64),repeat(CASE WHEN id='other' THEN '2' ELSE '1' END,64),repeat('c',64),now()+interval '1 hour',NULL
  FROM auth."user" WHERE id<>'unassigned';
RESET search_path;
SET LOCAL ROLE authenticated;
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['','unassigned','observer','recovery','api','other'] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','api','merchant','2')::text,true);
    IF (SELECT count(*) FROM tg_api_status)<>(CASE WHEN s IN ('api','other') THEN 1 ELSE 0 END)
       OR (SELECT count(*) FROM tg_observer_due)<>(CASE WHEN s='observer' THEN 1 ELSE 0 END)
       OR (SELECT count(*) FROM tg_recovery_due)<>(CASE WHEN s='recovery' THEN 1 ELSE 0 END)
       OR EXISTS(SELECT FROM tg_api_status WHERE pay_id<>repeat(CASE WHEN s='other' THEN '2' ELSE '1' END,64)
                  OR settlement<>'confirmed' OR observed<>2)
       OR EXISTS(SELECT FROM tg_observer_due WHERE pay_id<>repeat('1',64))
       OR EXISTS(SELECT FROM tg_recovery_due WHERE attempt_id<>repeat('1',64))
    THEN RAISE EXCEPTION 'scope failure %',s; END IF;
  END LOOP;
  BEGIN
    PERFORM 1 FROM tollguard_private.workloads;
    RAISE EXCEPTION 'direct access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_table_privilege('tg_api_status','INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'can write'; END IF;
END $$;
RESET ROLE;
UPDATE tollguard_private.workloads SET revoked_at=now() WHERE subject='api';
UPDATE tollguard_private.workloads SET expires_at=now()-interval '1 minute' WHERE subject='observer';
UPDATE tollguard_private.access_grants SET can_read=false WHERE merchant_id=repeat('2',64);
UPDATE tollguard_private.sponsor_attempts SET lease_until=now()+interval '2 minutes';
SET LOCAL ROLE authenticated;
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['api','observer','other','recovery'] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',s)::text,true);
    IF EXISTS(SELECT FROM tg_api_status) OR EXISTS(SELECT FROM tg_observer_due)
      OR EXISTS(SELECT FROM tg_recovery_due) THEN RAISE EXCEPTION 'unexpected access %',s; END IF;
  END LOOP;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_class c CROSS JOIN (VALUES ('anon'),('service_role')) AS r(name)
    WHERE c.relnamespace='public'::regnamespace AND c.relname LIKE 'tg_%'
    AND has_table_privilege(r.name,c.oid,'SELECT,INSERT,UPDATE,DELETE'))
  THEN RAISE EXCEPTION 'unexpected role privilege'; END IF;
END $$;
ROLLBACK;
\echo 'OK: scoped workloads, tenant isolation, ACL, expiry, revocation, leases'
