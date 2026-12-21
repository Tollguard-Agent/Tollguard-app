-- M14.9: never infer the reason for a historical denial. Keep existing RPC grants.
SET LOCAL search_path=tollguard_private,pg_catalog,pg_temp;
ALTER TABLE sponsor_attempts ADD COLUMN denial_code text CHECK (
 denial_code IS NULL OR (state='denied' AND tx_id IS NULL AND sponsor_nonce IS NULL AND denial_code IN
 ('PAYER_DAILY_LIMIT','SPONSOR_INSUFFICIENT_STX','SPONSOR_POLICY','PAYER_INSUFFICIENT_SBTC',
  'FEE_CHANGED','SPONSOR_BUSY','SPONSOR_NONCE_CONFLICT','PAYER_NONCE_MISMATCH','SPONSOR_BUDGET_EXCEEDED',
  'QUOTE_EXPIRED','SIGNING_INTERRUPTED','DEPENDENCY_UNAVAILABLE')));

-- Only state changes, no proof, wallet address, IP, ciphertext or authentication data.
CREATE TABLE sponsor_trace (
 attempt_id tg_id NOT NULL REFERENCES sponsor_attempts(attempt_id) ON DELETE CASCADE,
 at_time timestamptz NOT NULL DEFAULT clock_timestamp(),
 stage text NOT NULL, code text, generation integer NOT NULL,
 PRIMARY KEY(attempt_id,stage)
);
ALTER TABLE sponsor_trace ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sponsor_trace FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION record_sponsor_transition() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
BEGIN
 IF TG_OP='INSERT' OR OLD.state IS DISTINCT FROM NEW.state THEN
  INSERT INTO sponsor_trace(attempt_id,stage,code,generation)
   VALUES(NEW.attempt_id,NEW.state,NEW.denial_code,NEW.generation);
 END IF;
 RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION record_sponsor_transition() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER sponsor_transition AFTER INSERT OR UPDATE OF state ON sponsor_attempts
 FOR EACH ROW EXECUTE FUNCTION record_sponsor_transition();

CREATE OR REPLACE FUNCTION public.tg_progress(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE recovery boolean:=coalesce(p->>'mode'='recovery',false); w workloads; a sponsor_attempts;
  target text:=p->>'state'; keep boolean;
BEGIN
  w:=writer(CASE WHEN recovery THEN 'recovery' ELSE 'sponsor' END);
  SELECT * INTO a FROM sponsor_attempts WHERE attempt_id=p->>'attemptId'
    AND operator_id=w.operator_id AND merchant_id=w.merchant_id AND credential_hash=w.credential_hash
    AND generation=(p->>'generation')::integer AND lease_subject=w.subject FOR UPDATE;
  IF NOT FOUND OR a.lease_until IS NULL OR a.lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'STALE_WORKER'; END IF;
  IF (CASE a.state
    WHEN 'queued' THEN NOT recovery AND target IN ('signing','denied')
    WHEN 'signing' THEN target IN ('denied','review') OR (NOT recovery AND target='signed')
    WHEN 'signed' THEN target='review' OR (NOT recovery AND target='broadcasting')
    WHEN 'broadcasting' THEN target IN ('submitted','spent','review')
    WHEN 'submitted' THEN target IN ('spent','review')
    WHEN 'review' THEN recovery AND a.tx_id IS NOT NULL AND target='spent'
    ELSE false END) IS NOT TRUE THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;
  IF target IN ('signing','broadcasting') AND NOT EXISTS(
    SELECT FROM sponsor_routes r JOIN offers o ON o.pay_id=a.pay_id
      WHERE r.operator_id=w.operator_id AND r.merchant_id=w.merchant_id AND r.credential_hash=w.credential_hash
      AND r.sponsor=a.sponsor AND r.mode=a.mode AND r.delegation_id=a.delegation_id AND r.enabled
      AND r.max_fee>=a.fee AND (o.terms->>'expires')::bigint>extract(epoch FROM clock_timestamp())
      FOR SHARE OF r) THEN RAISE EXCEPTION 'SPONSOR_POLICY'; END IF;
  IF target='signed' THEN
    IF (p->>'txId' ~ '^[a-f0-9]{64}$' AND p->>'sponsorNonce' ~ '^(0|[1-9][0-9]{0,19})$'
      AND (p->>'sponsorNonce')::numeric<=18446744073709551615
      AND length(p->>'signedBox') BETWEEN 1 AND 32768) IS NOT TRUE THEN RAISE EXCEPTION 'INVALID_SIGNATURE_RECORD'; END IF;
    a.tx_id:=p->>'txId';
    a.sponsor_nonce:=(p->>'sponsorNonce')::numeric;
    a.signed_box:=p->>'signedBox';
  END IF;
  IF p?'error' AND (target<>'denied' OR jsonb_typeof(p->'error')<>'string')
    THEN RAISE EXCEPTION 'INVALID_DENIAL'; END IF;
  keep:=target IN ('signing','signed','broadcasting');
  UPDATE sponsor_attempts SET state=target,denial_code=p->>'error',tx_id=a.tx_id,sponsor_nonce=a.sponsor_nonce,signed_box=a.signed_box,
    lease_until=CASE WHEN keep THEN a.lease_until END,lease_subject=CASE WHEN keep THEN w.subject END,
    next_check=clock_timestamp()+interval '2 seconds' WHERE attempt_id=a.attempt_id;
  RETURN jsonb_build_object('state',target);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'SPONSOR_CONFLICT';
END $$;
CREATE OR REPLACE FUNCTION public.tg_context(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads; o offers; a sponsor_attempts; v payment_views; d deliveries;
  watching boolean:=coalesce(p->>'purpose'='observe',false); fresh boolean;
BEGIN
 w:=writer(CASE WHEN watching THEN 'observer' ELSE 'api' END);
 SELECT * INTO o FROM offers WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id
 AND issued_by=w.credential_hash AND pay_id=p->>'payId';
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 SELECT * INTO a FROM sponsor_attempts WHERE pay_id=o.pay_id AND operator_id=w.operator_id
 AND merchant_id=w.merchant_id AND credential_hash=w.credential_hash;
 SELECT * INTO v FROM payment_views WHERE pay_id=o.pay_id AND tx_id=a.tx_id;
 IF watching THEN
   IF a.tx_id IS NULL OR a.sponsor_nonce IS NULL OR a.state NOT IN ('broadcasting','submitted','spent','review')
     THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
   RETURN jsonb_build_object('terms',o.terms,'digest',o.commitment,'txId',a.tx_id,'fee',a.fee::text,
     'payerNonce',a.payer_nonce::text,'sponsorNonce',a.sponsor_nonce::text,'revision',coalesce(v.revision,0)::text,
     'cursor',coalesce(v.cursor_data,'[]'::jsonb),'started',clock_timestamp());
 END IF;
 SELECT * INTO d FROM deliveries WHERE pay_id=o.pay_id AND tx_id=a.tx_id;
 fresh:=v.checked_at BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp();
 RETURN jsonb_build_object('terms',o.terms,'commitment',o.commitment,'txId',a.tx_id,'state',a.state,
   'error',CASE WHEN a.state='denied' AND a.tx_id IS NULL THEN coalesce(a.denial_code,'SPONSOR_DENIED') END,
   'delivery',CASE WHEN d.outcome='reserved' AND d.reserved_at<=clock_timestamp()-interval '30 seconds'
     THEN 'uncertain' ELSE coalesce(d.outcome,'ungranted') END,
   'incident',coalesce(v.incident,false),'observed',CASE WHEN fresh THEN v.observed ELSE 0 END,
   'settlement',CASE WHEN fresh THEN v.settlement WHEN v.pay_id IS NOT NULL THEN 'reconciling'
     WHEN a.state='denied' THEN 'failed' WHEN a.state IN ('submitted','spent') THEN 'submitted'
     WHEN a.state IN ('broadcasting','review') THEN 'reconciling' ELSE 'pending' END);
END $$;
CREATE OR REPLACE FUNCTION public.tg_sponsor_head(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('sponsor'); s sandbox_routes; a sponsor_attempts; enabled boolean;
BEGIN
  IF (p='{}'::jsonb OR (jsonb_typeof(p)='object' AND p-'attemptId'='{}'::jsonb
      AND jsonb_typeof(p->'attemptId')='string' AND p->>'attemptId' ~ '^[a-f0-9]{64}$')) IS NOT TRUE
    THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  SELECT * INTO s FROM sandbox_routes WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id
    AND credential_hash=w.credential_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE='42501'; END IF;
  SELECT r.enabled AND r.max_fee<=10000 AND s.accepting INTO STRICT enabled FROM sponsor_routes r
    WHERE r.operator_id=s.operator_id AND r.merchant_id=s.merchant_id AND r.credential_hash=s.credential_hash
      AND r.mode=s.mode AND r.sponsor=s.sponsor;
  SELECT * INTO a FROM sponsor_attempts WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id
    AND credential_hash=s.credential_hash AND sponsor=s.sponsor AND mode=s.mode
    AND CASE WHEN p?'attemptId' THEN attempt_id=p->>'attemptId' ELSE state NOT IN ('spent','denied') END;
  RETURN jsonb_build_object('operatorId',w.operator_id,'merchantId',w.merchant_id,'sponsor',s.sponsor,
    'enabled',enabled,'attemptId',a.attempt_id,'state',a.state,'txId',a.tx_id,
    'fee',a.fee::text,'error',a.denial_code,
    'trace',CASE WHEN p?'attemptId' AND a.attempt_id IS NOT NULL THEN
     (SELECT jsonb_agg(jsonb_build_object('at',t.at_time,'stage',t.stage,'code',t.code,'generation',t.generation)
       ORDER BY t.at_time) FROM sponsor_trace t WHERE t.attempt_id=a.attempt_id) END,'sponsorNonce',a.sponsor_nonce::text);
END $$;
