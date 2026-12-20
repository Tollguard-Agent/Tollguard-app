-- Server identities only. No scope selectors, vault material or grant hashes in responses.
CREATE FUNCTION public.tg_identity(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads;
BEGIN
 SELECT x.* INTO w FROM workloads x JOIN access_grants g USING(operator_id,merchant_id,credential_hash)
 WHERE x.subject=auth.uid() AND x.capability=p->>'capability' AND x.revoked_at IS NULL
   AND g.revoked_at IS NULL AND g.can_read AND least(g.valid_until,x.expires_at)>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('operatorId',w.operator_id,'merchantId',w.merchant_id,
   'capability',w.capability,'writes',w.writes_enabled,'expiresAt',w.expires_at);
END $$;

CREATE FUNCTION public.tg_context(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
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
   'delivery',CASE WHEN d.outcome='reserved' AND d.reserved_at<=clock_timestamp()-interval '30 seconds'
     THEN 'uncertain' ELSE coalesce(d.outcome,'ungranted') END,
   'incident',coalesce(v.incident,false),'observed',CASE WHEN fresh THEN v.observed ELSE 0 END,
   'settlement',CASE WHEN fresh THEN v.settlement WHEN v.pay_id IS NOT NULL THEN 'reconciling'
     WHEN a.state='denied' THEN 'failed' WHEN a.state IN ('submitted','spent') THEN 'submitted'
     WHEN a.state IN ('broadcasting','review') THEN 'reconciling' ELSE 'pending' END);
END $$;

-- Status proofs are single-use across API replicas.
CREATE FUNCTION public.tg_status_nonce(p jsonb) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api');
BEGIN
 INSERT INTO status_nonces SELECT pay_id,p->>'nonce',clock_timestamp()+interval '10 minutes'
 FROM offers WHERE pay_id=p->>'payId' AND operator_id=w.operator_id AND merchant_id=w.merchant_id
   AND issued_by=w.credential_hash AND p->>'nonce' ~ '^[a-f0-9]{32}$'
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.tg_identity(jsonb),public.tg_context(jsonb),public.tg_status_nonce(jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_identity(jsonb),public.tg_context(jsonb),public.tg_status_nonce(jsonb) TO authenticated;
