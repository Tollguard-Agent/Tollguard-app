-- M14.1: opt-in only. No identity, spending grant or live route is created.
SET LOCAL search_path = tollguard_private, pg_catalog, pg_temp;

CREATE TABLE sandbox_routes (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  credential_hash tg_id NOT NULL,
  sponsor text NOT NULL UNIQUE,
  mode text NOT NULL DEFAULT 'managed' CHECK (mode='managed'),
  origin text NOT NULL CHECK (origin ~ '^https://[a-z0-9.-]+$'),
  payer_daily integer NOT NULL CHECK (payer_daily BETWEEN 1 AND 100),
  ip_minute integer NOT NULL CHECK (ip_minute BETWEEN 1 AND 600),
  global_minute integer NOT NULL CHECK (global_minute BETWEEN ip_minute AND 6000),
  accepting boolean NOT NULL DEFAULT false,
  PRIMARY KEY(operator_id,merchant_id),
  FOREIGN KEY(operator_id,merchant_id,credential_hash,sponsor,mode) REFERENCES sponsor_routes
);
CREATE TABLE sandbox_rates (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  lane text NOT NULL CHECK (lane IN ('new','resume','info')),
  bucket bigint NOT NULL,
  hits integer NOT NULL CHECK (hits>0),
  sources jsonb NOT NULL,
  PRIMARY KEY(operator_id,merchant_id,lane),
  FOREIGN KEY(operator_id,merchant_id) REFERENCES sandbox_routes
);
ALTER TABLE sandbox_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sandbox_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sandbox_routes,sandbox_rates FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX sandbox_usage ON sponsor_attempts(operator_id,merchant_id,payer,reserved_day)
 WHERE state<>'denied';

-- No merchant, principal or credential is accepted from the caller.
CREATE FUNCTION public.tg_sandbox_gate(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE
  w workloads:=writer('api');
  s sandbox_routes;
  lane_name text:=p->>'lane';
  source_hash text:=p->>'sourceHash';
  minute_id bigint;
  hits_now integer;
  open_gate boolean;
  recipient text;
BEGIN
  IF (jsonb_typeof(p)='object' AND p-ARRAY['lane','sourceHash']='{}' AND
      lane_name IN ('new','resume','info') AND jsonb_typeof(p->'sourceHash')='string'
      AND source_hash ~ '^[a-f0-9]{64}$') IS NOT TRUE THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  SELECT * INTO s FROM sandbox_routes WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id
    AND credential_hash=w.credential_hash FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE='42501'; END IF;
  SELECT r.enabled AND r.max_fee<=10000 AND s.accepting, a.payee INTO open_gate,recipient
    FROM sponsor_routes r JOIN resource_policies a USING(operator_id,merchant_id,sponsor)
    WHERE r.operator_id=w.operator_id AND r.merchant_id=w.merchant_id AND r.credential_hash=w.credential_hash
      AND r.sponsor=s.sponsor AND r.mode='managed' AND a.active AND a.resource='agent-pass' AND a.version=1
      AND a.sponsorship='managed' AND a.amount=125 AND a.depth=2 AND a.strict_deployment IS NULL
      AND a.public_origin=s.origin AND a.request_hash=encode(sha256(convert_to('GET'||chr(10)||s.origin||'/agent-pass','UTF8')),'hex');
  IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_MISMATCH'; END IF;
  minute_id:=floor(extract(epoch FROM clock_timestamp())/60);
  INSERT INTO sandbox_rates AS b VALUES (w.operator_id,w.merchant_id,lane_name,minute_id,1,jsonb_build_object(source_hash,1))
    ON CONFLICT (operator_id,merchant_id,lane) DO UPDATE SET bucket=minute_id,
      hits=CASE WHEN b.bucket<minute_id THEN 1 ELSE b.hits+1 END,
      sources=CASE WHEN b.bucket<minute_id THEN excluded.sources ELSE
        b.sources || jsonb_build_object(source_hash,coalesce((b.sources->>source_hash)::integer,0)+1) END
    WHERE b.bucket<minute_id OR (b.bucket=minute_id AND b.hits<s.global_minute
      AND coalesce((b.sources->>source_hash)::integer,0)<s.ip_minute)
    RETURNING hits INTO hits_now;
  IF hits_now IS NULL THEN RETURN jsonb_build_object('limited',true); END IF;
  RETURN jsonb_build_object('accepting',open_gate,'sponsor',s.sponsor,'payee',recipient,
    'origin',s.origin,'payerDaily',s.payer_daily);
END $$;
REVOKE ALL ON FUNCTION public.tg_sandbox_gate(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_sandbox_gate(jsonb) TO authenticated;

-- Existing RPCs retain their signatures. Enforce pause at both insert boundaries,
-- even when a stale gateway has already obtained an affirmative gate response.
CREATE FUNCTION sandbox_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE s sandbox_routes; o offers; cred tg_id; wallet text;
BEGIN
  SELECT * INTO s FROM sandbox_routes
    WHERE operator_id=NEW.operator_id AND merchant_id=NEW.merchant_id FOR SHARE;
  IF NOT FOUND THEN
    IF TG_TABLE_NAME='offers' THEN wallet:=NEW.terms->>'sponsor'; ELSE wallet:=NEW.sponsor; END IF;
    IF EXISTS (SELECT FROM sandbox_routes WHERE sponsor=wallet)
    THEN RAISE EXCEPTION 'SPONSOR_POLICY'; END IF;
    RETURN NEW;
  END IF;
  IF NOT s.accepting THEN RAISE EXCEPTION 'SANDBOX_PAUSED'; END IF;
  IF TG_TABLE_NAME='offers' THEN
    o:=NEW; cred:=o.issued_by;
  ELSE
    SELECT * INTO STRICT o FROM offers WHERE pay_id=NEW.pay_id AND operator_id=s.operator_id AND merchant_id=s.merchant_id;
    cred:=NEW.credential_hash;
    IF NEW.mode<>'managed' OR NEW.fee>10000 OR NEW.sponsor<>s.sponsor THEN RAISE EXCEPTION 'SPONSOR_POLICY'; END IF;
  END IF;
  IF cred IS DISTINCT FROM s.credential_hash OR o.issued_by IS DISTINCT FROM s.credential_hash
    OR o.resource<>'agent-pass' OR o.version<>1 OR o.terms->>'sponsor' IS DISTINCT FROM s.sponsor
    OR o.terms->>'payer' IN (s.sponsor,o.terms->>'payee')
    OR NOT EXISTS (SELECT FROM resource_policies a JOIN sponsor_routes r USING(operator_id,merchant_id,sponsor)
      WHERE a.operator_id=s.operator_id AND a.merchant_id=s.merchant_id AND a.sponsor=s.sponsor
      AND a.resource=o.resource AND a.version=o.version AND a.active AND a.public_origin=s.origin
      AND a.request_hash=encode(sha256(convert_to('GET'||chr(10)||s.origin||'/agent-pass','UTF8')),'hex')
      AND a.request_hash=o.terms->>'requestHash' AND a.payee=o.terms->>'payee' AND a.sponsorship='managed'
      AND a.amount=125 AND a.depth=2 AND a.strict_deployment IS NULL AND r.enabled
      AND r.credential_hash=s.credential_hash AND r.mode=s.mode AND r.max_fee<=10000)
  THEN RAISE EXCEPTION 'SPONSOR_POLICY'; END IF;
  IF TG_TABLE_NAME='sponsor_attempts' THEN
    -- reserve_attempt already holds the three budget locks, including merchant.
    IF (SELECT count(*) FROM sponsor_attempts WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id
        AND payer=NEW.payer AND state<>'denied' AND (state<>'spent' OR reserved_day=NEW.reserved_day))>=s.payer_daily
    THEN RAISE EXCEPTION 'PAYER_DAILY_LIMIT'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION sandbox_check() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER sandbox_check_offer BEFORE INSERT ON offers FOR EACH ROW EXECUTE FUNCTION sandbox_check();
CREATE TRIGGER sandbox_check_attempt BEFORE INSERT ON sponsor_attempts FOR EACH ROW EXECUTE FUNCTION sandbox_check();

-- Fail the deployment if default Data API permissions differ from our assumptions.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_class c CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) r(role_name)
    WHERE c.relnamespace='tollguard_private'::regnamespace AND c.relname IN ('sandbox_rates','sandbox_routes')
      AND (NOT c.relrowsecurity OR has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE')))
    OR has_function_privilege('anon','public.tg_sandbox_gate(jsonb)','EXECUTE')
    OR has_function_privilege('service_role','public.tg_sandbox_gate(jsonb)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.tg_sandbox_gate(jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'UNSAFE_SANDBOX_ACL'; END IF;
END $$;
