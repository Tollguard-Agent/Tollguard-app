-- M14.2. Drafts consume a one-use proof only. No payable offer, event or sponsor hold.
SET LOCAL search_path=tollguard_private,pg_catalog,pg_temp;
CREATE FUNCTION public.tg_sandbox_draft(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api'); gate jsonb;
BEGIN
  IF (jsonb_typeof(p)='object' AND p-ARRAY['sourceHash','purchaseId','nonce']='{}'
    AND jsonb_typeof(p->'purchaseId')='string' AND p->>'purchaseId' ~ '^[0-9a-f]{64}$'
    AND jsonb_typeof(p->'nonce')='string' AND p->>'nonce' ~ '^[0-9a-f]{32}$') IS NOT TRUE
  THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  gate:=public.tg_sandbox_gate(jsonb_build_object('lane','new','sourceHash',p->'sourceHash'));
  IF gate @> '{"limited":true}' THEN RETURN gate; END IF;
  IF gate->'accepting' IS DISTINCT FROM 'false'::jsonb OR NOT EXISTS (
    SELECT FROM sandbox_routes s JOIN sponsor_routes r USING(operator_id,merchant_id,credential_hash,sponsor,mode)
    WHERE s.operator_id=w.operator_id AND s.merchant_id=w.merchant_id AND s.credential_hash=w.credential_hash
      AND NOT s.accepting AND NOT r.enabled FOR SHARE OF r)
  THEN RAISE EXCEPTION 'POLICY_MISMATCH'; END IF;
  DELETE FROM quote_nonces WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id AND retain_until<clock_timestamp();
  INSERT INTO quote_nonces VALUES(w.operator_id,w.merchant_id,p->>'purchaseId',p->>'nonce',clock_timestamp()+interval '10 minutes')
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('replay',true); END IF;
  RETURN gate||jsonb_build_object('operatorId',w.operator_id,'merchantId',w.merchant_id,'quoteOnly',true);
END $$;
REVOKE ALL ON FUNCTION public.tg_sandbox_draft(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_sandbox_draft(jsonb) TO authenticated;

-- Only bind the verified immutable auth subject present in this branch.
-- No email, password, bearer, private key or user-supplied metadata in the migration.
DO $$
DECLARE
  op tg_id:='67849940b96503815af6355425492c000e6de4efb2dd807a60f36d1f45dc0ed4'; merchant tg_id:='fd6bcfad401f72967a5adc2ef05ffea7c7d61f8b9c2d80ee88ef5f1bfdfcef4d';
  recipient text:='ST39FXZ36WQTVSKH6XD03BY1JWE2PEBX34RFNX1VM'; wallet text:='ST310QG8BFZVRV9JE9EZT08REH2KS4ZWS6W41TFTC';
  site text:='https://sandbox.tollguard.dev';
  subject_id text; cred tg_id;
  deadline timestamptz:=clock_timestamp()+interval '30 days';
BEGIN
  BEGIN
  SELECT u.id,b.digest INTO STRICT subject_id,cred FROM auth."user" u JOIN (VALUES
    ('a2c6d847bfc223473622841cdccaa45fa4c65ceb833d2f754824446b05ccc50e','82591d289ebacd79f3a0bf3ffe52634bceb9c0d06ea9a0475f60466587fc2904'),
    ('490120bd3dd8abb31a76e2ee6ff1cc3afb0173711092ad4f587f3e961ee25582','b4257c69a6721f5ff92657ec03f3a304fccf353ee5e0eb59429a4f39903f8ed5')
  ) b(principal,digest) ON encode(sha256(convert_to(u.id,'UTF8')),'hex')=b.principal;
  EXCEPTION WHEN no_data_found THEN RETURN; END;
  INSERT INTO access_grants VALUES(cred,op,merchant,'merchant',true,true,deadline,NULL);
  INSERT INTO resource_policies VALUES(op,merchant,'agent-pass',1,
    encode(sha256(convert_to('GET'||chr(10)||site||'/agent-pass','UTF8')),'hex'),recipient,wallet,'managed',125,2,true,site,NULL);
  INSERT INTO sponsor_limits VALUES('merchant',op||':'||merchant,50000),('wallet',wallet,50000),('delegation',op||':'||merchant,50000);
  INSERT INTO sponsor_routes VALUES(op,merchant,cred,wallet,'managed',merchant,10000,false);
  INSERT INTO sandbox_routes(operator_id,merchant_id,credential_hash,sponsor,origin,payer_daily,ip_minute,global_minute,accepting)
    VALUES(op,merchant,cred,wallet,site,2,30,180,false);
  INSERT INTO workloads(subject,capability,operator_id,merchant_id,credential_hash,expires_at,writes_enabled)
    VALUES(subject_id,'api',op,merchant,cred,deadline,true);
END $$;
