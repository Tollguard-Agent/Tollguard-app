-- Only provisioned server principals may invoke a command. The definer owns
-- the tables and bypasses RLS, so every command must enforce the same tuple.
ALTER TABLE tollguard_private.workloads ADD COLUMN writes_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE tollguard_private.workloads DROP CONSTRAINT workloads_capability_check;
ALTER TABLE tollguard_private.workloads ADD CONSTRAINT workloads_capability_check
  CHECK (capability IN ('api','observer','recovery','sponsor'));
ALTER TABLE tollguard_private.offers ADD COLUMN issued_by tollguard_private.tg_id;
ALTER TABLE tollguard_private.sponsor_attempts ADD COLUMN lease_subject text;
ALTER TABLE tollguard_private.deliveries ADD COLUMN reserved_by text;

CREATE FUNCTION tollguard_private.writer(required text)
RETURNS tollguard_private.workloads LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads; deadline timestamptz;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'UNSUPPORTED_ISOLATION';
  END IF;
  SELECT x.* INTO w FROM workloads x
    WHERE x.subject=auth.uid() AND x.capability=required AND x.writes_enabled
      AND x.revoked_at IS NULL FOR SHARE;
  SELECT valid_until INTO deadline FROM access_grants
    WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id AND credential_hash=w.credential_hash
      AND can_read AND (can_issue OR required IN ('observer','recovery')) AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND OR least(deadline,w.expires_at)<=clock_timestamp() THEN
    RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN w;
END $$;

-- Bind the exact validated quote to an active policy. The API validates the
-- Clarity commitment, addresses and strict issuer proof before calling this.
CREATE FUNCTION public.tg_issue(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api'); q jsonb:=p->'terms'; r resource_policies; o offers;
  issued bigint:=(q->>'issued')::bigint; expiry bigint:=(q->>'expires')::bigint;
BEGIN
  IF (jsonb_typeof(q)='object' AND q->>'operatorId'=w.operator_id AND q->>'merchantId'=w.merchant_id
    AND q->>'payId' ~ '^[0-9a-f]{64}$' AND q->>'purchaseId' ~ '^[0-9a-f]{64}$'
    AND q->>'deliveryHash' ~ '^[0-9a-f]{64}$' AND q->>'payer' ~ '^S[TN][A-Z0-9]{20,40}$'
    AND jsonb_typeof(q->'payId')='string' AND jsonb_typeof(q->'purchaseId')='string'
    AND jsonb_typeof(q->'deliveryHash')='string'
    AND (q-ARRAY['operatorId','merchantId','payId','purchaseId','deliveryHash','requestHash','resourceHash',
        'subjectHash','payer','payee','amount','sponsorship','sponsor','depth','issued','expires','mode','settlement'])='{}'
    AND p->>'commitment' ~ '^[0-9a-f]{64}$' AND octet_length(q::text)<=4096) IS NOT TRUE
    THEN RAISE EXCEPTION 'INVALID_QUOTE'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(w.operator_id||w.merchant_id||(q->>'purchaseId'),0));
  IF EXISTS (SELECT FROM retired_purchases WHERE operator_id=w.operator_id
      AND merchant_id=w.merchant_id AND purchase_id=q->>'purchaseId') THEN
    RAISE EXCEPTION 'PURCHASE_CONFLICT';
  END IF;
  SELECT * INTO o FROM offers WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id
    AND purchase_id=q->>'purchaseId';
  IF FOUND THEN
    IF o.issued_by IS DISTINCT FROM w.credential_hash OR o.terms<>q OR o.resource IS DISTINCT FROM (p->>'resource')
      OR o.commitment<>p->>'commitment' OR o.issuer_signature IS DISTINCT FROM (p->>'signature')
      THEN RAISE EXCEPTION 'PURCHASE_CONFLICT'; END IF;
    RETURN jsonb_build_object('payId',o.pay_id,'created',false);
  END IF;
  SELECT * INTO r FROM resource_policies WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id
    AND resource=p->>'resource' AND active FOR SHARE;
  IF NOT FOUND OR (q @> jsonb_build_object('operatorId',w.operator_id,'merchantId',w.merchant_id,
    'resourceHash',encode(sha256(convert_to(r.resource||':'||r.version,'UTF8')),'hex'),
    'requestHash',r.request_hash,'amount',r.amount::text,'depth',r.depth,'payee',r.payee,
    'sponsor',r.sponsor,'sponsorship',r.sponsorship,'subjectHash',NULL,'issued',issued,'expires',expiry)
    AND issued<=extract(epoch FROM clock_timestamp()) AND expiry=issued+120
    AND expiry>extract(epoch FROM clock_timestamp())
    AND CASE WHEN r.strict_deployment IS NULL THEN q @> '{"mode":"standard","settlement":null}'::jsonb
      ELSE q->>'mode'='strict' AND ((q->'settlement')-'expiryHeight')=r.strict_deployment
        AND q->'settlement'->>'expiryHeight' ~ '^[1-9][0-9]*$' END) IS NOT TRUE
    THEN RAISE EXCEPTION 'POLICY_MISMATCH'; END IF;
  IF r.strict_deployment IS NOT NULL THEN
    IF (p->>'nonce' ~ '^[a-f0-9]{32}$' AND jsonb_typeof(q->'settlement'->'expiryHeight')='number') IS NOT TRUE
      THEN RAISE EXCEPTION 'INVALID_NONCE'; END IF;
    INSERT INTO quote_nonces VALUES(w.operator_id,w.merchant_id,q->>'purchaseId',p->>'nonce',clock_timestamp()+interval '10 minutes');
  END IF;
  INSERT INTO offers(operator_id,merchant_id,purchase_id,pay_id,resource,version,terms,commitment,issuer_signature,issued_by)
    VALUES(w.operator_id,w.merchant_id,q->>'purchaseId',q->>'payId',r.resource,r.version,q,
      p->>'commitment',p->>'signature',w.credential_hash);
  RETURN jsonb_build_object('payId',q->>'payId','created',true);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'PURCHASE_CONFLICT';
END $$;

-- Called after proof, origin signature, fee and balance verification.
CREATE FUNCTION public.tg_admit(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api'); o offers;
BEGIN
  SELECT * INTO o FROM offers WHERE pay_id=p->>'payId' AND operator_id=w.operator_id
    AND merchant_id=w.merchant_id AND issued_by=w.credential_hash AND commitment=p->>'commitment' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF (p->>'fee' ~ '^[1-9][0-9]{0,19}$' AND p->>'payerNonce' ~ '^(0|[1-9][0-9]{0,19})$'
    AND (p->>'payerNonce')::numeric<=18446744073709551615 AND length(p->>'originBox') BETWEEN 1 AND 32768
    AND p->>'attemptId' ~ '^[0-9a-f]{64}$' AND p->>'nonce' ~ '^[a-f0-9]{32}$') IS NOT TRUE
    THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  IF EXISTS (SELECT FROM sponsor_attempts WHERE pay_id=o.pay_id) THEN RAISE EXCEPTION 'PAYMENT_IN_PROGRESS'; END IF;
  INSERT INTO status_nonces VALUES(o.pay_id,p->>'nonce',clock_timestamp()+interval '10 minutes');
  PERFORM set_config('tg.operator',w.operator_id,true),set_config('tg.merchant',w.merchant_id,true),
    set_config('tg.credential',w.credential_hash,true);
  -- reserve_sponsor locks the three budget rows in deterministic order.
  INSERT INTO sponsor_attempts(attempt_id,pay_id,fee,origin_box,payer_nonce)
    VALUES(p->>'attemptId',o.pay_id,(p->>'fee')::numeric,p->>'originBox',(p->>'payerNonce')::numeric);
  RETURN jsonb_build_object('admitted',true);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'ADMISSION_CONFLICT';
END $$;

CREATE FUNCTION public.tg_claim(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE recovery boolean:=p->>'mode'='recovery'; w workloads; a sponsor_attempts; o offers;
BEGIN
  w:=writer(CASE WHEN recovery THEN 'recovery' ELSE 'sponsor' END);
  SELECT * INTO a FROM sponsor_attempts WHERE attempt_id=p->>'attemptId'
    AND operator_id=w.operator_id AND merchant_id=w.merchant_id AND credential_hash=w.credential_hash
    AND (lease_until IS NULL OR lease_until<=clock_timestamp()) AND next_check<=clock_timestamp()
    AND (CASE WHEN recovery THEN state IN ('signing','signed','broadcasting','submitted','review')
      ELSE state IN ('queued','signing','signed','broadcasting','submitted') END)
    FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN jsonb_build_object('claimed',false); END IF;
  SELECT * INTO STRICT o FROM offers WHERE pay_id=a.pay_id AND operator_id=w.operator_id AND merchant_id=w.merchant_id;
  UPDATE sponsor_attempts SET generation=generation+1,lease_subject=w.subject,
    lease_until=clock_timestamp()+interval '60 seconds' WHERE attempt_id=a.attempt_id RETURNING * INTO a;
  RETURN jsonb_build_object('claimed',true,'generation',a.generation,'state',a.state,'payId',a.pay_id,
    'terms',o.terms,'commitment',o.commitment,'txId',a.tx_id,'originBox',a.origin_box,'signedBox',a.signed_box,
    'payerNonce',a.payer_nonce::text,'sponsorNonce',a.sponsor_nonce::text,'fee',a.fee::text);
END $$;

CREATE FUNCTION public.tg_progress(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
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
  keep:=target IN ('signing','signed','broadcasting');
  UPDATE sponsor_attempts SET state=target,tx_id=a.tx_id,sponsor_nonce=a.sponsor_nonce,signed_box=a.signed_box,
    lease_until=CASE WHEN keep THEN a.lease_until END,lease_subject=CASE WHEN keep THEN w.subject END,
    next_check=clock_timestamp()+interval '2 seconds' WHERE attempt_id=a.attempt_id;
  RETURN jsonb_build_object('state',target);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'SPONSOR_CONFLICT';
END $$;

-- Serialize changes to evidence and delivery on the same attempt row.
CREATE FUNCTION tollguard_private.lock_payment(w tollguard_private.workloads,p jsonb)
RETURNS tollguard_private.sponsor_attempts LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE a sponsor_attempts;
BEGIN
  SELECT s.* INTO a FROM sponsor_attempts s JOIN offers o USING(pay_id,operator_id,merchant_id)
    WHERE s.pay_id=p->>'payId' AND s.operator_id=w.operator_id AND s.merchant_id=w.merchant_id
    AND s.credential_hash=w.credential_hash AND s.tx_id=p->>'txId' AND o.commitment=p->>'commitment'
    AND s.state IN ('broadcasting','submitted','spent','review') FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  PERFORM writer(w.capability);
  RETURN a;
END $$;

-- Only the isolated observer attests to verified chain data. A revision
-- cannot be refreshed by a delayed poll with an older start time.
CREATE FUNCTION public.tg_observe(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('observer'); a sponsor_attempts:=lock_payment(w,p); v payment_views;
  started timestamptz:=(p->>'started')::timestamptz; n integer:=(p->>'observed')::integer;
  result text:=p->>'settlement'; blocks jsonb:=p->'cursor'; depth integer; incident_now boolean;
  rev bigint; snapshot jsonb;
BEGIN
  SELECT * INTO v FROM payment_views WHERE pay_id=a.pay_id;
  rev:=coalesce(v.revision,0);
  IF (p->>'revision')::bigint IS DISTINCT FROM rev OR started<=v.checked_at THEN RAISE EXCEPTION 'STALE_OBSERVATION'; END IF;
  SELECT (terms->>'depth')::integer INTO depth FROM offers WHERE pay_id=a.pay_id;
  IF (started BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()
    AND jsonb_typeof(blocks)='array' AND jsonb_array_length(blocks)<=65 AND octet_length(blocks::text)<=65536
    AND n>=0 AND result IN ('confirmed','included','submitted','failed','reconciling')
    AND CASE WHEN result='confirmed' THEN n>=depth AND NOT coalesce((p->>'lost')::boolean,false)
      WHEN result='included' THEN n>0 AND n<depth ELSE n=0 END) IS NOT TRUE
    THEN RAISE EXCEPTION 'INVALID_EVIDENCE'; END IF;
  IF n>0 AND (blocks->0->>'hash' ~ '^0x[0-9a-f]{64}$' AND blocks->0->>'index' ~ '^0x[0-9a-f]{64}$'
    AND blocks->-1->>'index' ~ '^0x[0-9a-f]{64}$' AND (blocks->0->>'height')::int>0
    AND (blocks->-1->>'height')::int-(blocks->0->>'height')::int+1=n
    AND jsonb_array_length(blocks)=least(65,n)) IS NOT TRUE THEN RAISE EXCEPTION 'INVALID_CURSOR'; END IF;
  incident_now:=coalesce(v.incident,false) OR (EXISTS(SELECT FROM deliveries WHERE pay_id=a.pay_id)
    AND (coalesce((p->>'lost')::boolean,false) OR result='failed' OR
      (n>0 AND v.cursor_data->0->>'index' IS DISTINCT FROM blocks->0->>'index')));
  INSERT INTO payment_views AS pv(pay_id,tx_id,revision,settlement,observed,checked_at,block_height,block_hash,
    cursor_data,reason,incident)
    VALUES(a.pay_id,a.tx_id,rev+1,result,n,started,(blocks->0->>'height')::int,blocks->0->>'hash',
      blocks,left(p->>'reason',100),incident_now)
    ON CONFLICT(pay_id) DO UPDATE SET revision=excluded.revision,settlement=result,observed=n,checked_at=started,
      block_height=excluded.block_height,block_hash=excluded.block_hash,cursor_data=blocks,
      reason=excluded.reason,incident=incident_now RETURNING to_jsonb(pv)-'cursor_data' INTO snapshot;
  INSERT INTO payment_history VALUES(a.pay_id,rev+1,snapshot||jsonb_build_object('tip',blocks->-1->>'index'));
  RETURN jsonb_build_object('revision',rev+1,'incident',incident_now);
END $$;

-- The API first verifies the signed resume request or the authenticated
-- admission. Never retry a grant after a lost response.
CREATE FUNCTION public.tg_reserve(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api'); a sponsor_attempts:=lock_payment(w,p); token text;
BEGIN
  IF EXISTS(SELECT FROM deliveries WHERE pay_id=a.pay_id) THEN RETURN '{"error":"PAYMENT_REPLAY"}'; END IF;
  IF (p->>'nonce' ~ '^[a-f0-9]{32}$') IS NOT TRUE THEN RAISE EXCEPTION 'INVALID_NONCE'; END IF;
  INSERT INTO status_nonces VALUES(a.pay_id,p->>'nonce',clock_timestamp()+interval '10 minutes') ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN '{"error":"NONCE_REPLAY"}'; END IF;
  token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  INSERT INTO deliveries(pay_id,tx_id,revision,token_hash,reserved_by)
    SELECT v.pay_id,v.tx_id,v.revision,encode(sha256(convert_to(token,'UTF8')),'hex'),w.subject
    FROM payment_views v JOIN offers o USING(pay_id)
    WHERE v.pay_id=a.pay_id AND v.tx_id=a.tx_id AND v.settlement='confirmed' AND NOT v.incident
      AND v.observed>=(o.terms->>'depth')::int
      AND v.checked_at BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN '{"error":"PAYMENT_NOT_READY"}'; END IF;
  RETURN jsonb_build_object('token',token,'transaction',a.tx_id);
END $$;

CREATE FUNCTION public.tg_finish(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api'); a sponsor_attempts:=lock_payment(w,p);
BEGIN
  IF (p->>'outcome' IN ('served','uncertain') AND p->>'token' ~ '^[a-f0-9]{64}$') IS NOT TRUE
    THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  UPDATE deliveries SET outcome=p->>'outcome',finished_at=clock_timestamp()
    WHERE pay_id=a.pay_id AND tx_id=a.tx_id AND reserved_by=w.subject AND outcome='reserved'
    AND token_hash=encode(sha256(convert_to(p->>'token','UTF8')),'hex')
    AND reserved_at>clock_timestamp()-interval '30 seconds';
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  RETURN jsonb_build_object('delivery',p->>'outcome');
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA tollguard_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.tg_issue(jsonb),public.tg_admit(jsonb),public.tg_claim(jsonb),
  public.tg_progress(jsonb),public.tg_observe(jsonb),public.tg_reserve(jsonb),public.tg_finish(jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_issue(jsonb),public.tg_admit(jsonb),public.tg_claim(jsonb),
  public.tg_progress(jsonb),public.tg_observe(jsonb),public.tg_reserve(jsonb),public.tg_finish(jsonb)
  TO authenticated;

-- Catch unexpected provider defaults during migration, before provisioning.
DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN SELECT oid::regprocedure FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname IN
      ('tg_issue','tg_admit','tg_claim','tg_progress','tg_observe','tg_reserve','tg_finish')
  LOOP
    IF has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('service_role',fn,'EXECUTE')
       OR NOT has_function_privilege('authenticated',fn,'EXECUTE')
    THEN RAISE EXCEPTION 'UNSAFE_RPC_ACL'; END IF;
  END LOOP;
END $$;
