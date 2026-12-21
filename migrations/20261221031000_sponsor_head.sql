-- M14.3. The partial sponsor_busy index guarantees at most one unresolved job.
-- A lost final acknowledgement can also be recovered by exact attempt id.
CREATE FUNCTION public.tg_sponsor_head(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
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
    'fee',a.fee::text,'sponsorNonce',a.sponsor_nonce::text);
END $$;
REVOKE ALL ON FUNCTION public.tg_sponsor_head(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_sponsor_head(jsonb) TO authenticated;
