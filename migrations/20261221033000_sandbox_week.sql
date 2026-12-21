-- One testnet pilot. Applied once per provisioned environment, never extended on redeploy.
SET LOCAL search_path=tollguard_private,pg_catalog,pg_temp;
DO $$
DECLARE s sandbox_routes; deadline timestamptz:=clock_timestamp()+interval '168 hours';
BEGIN
 SELECT * INTO s FROM sandbox_routes WHERE merchant_id='fd6bcfad401f72967a5adc2ef05ffea7c7d61f8b9c2d80ee88ef5f1bfdfcef4d'
 AND operator_id='67849940b96503815af6355425492c000e6de4efb2dd807a60f36d1f45dc0ed4'
 AND sponsor='ST1Z7NA08D626FD7CDF5WZ80T6AH4KG5PCBWHE05K' FOR UPDATE;
 IF NOT FOUND OR s.accepting THEN RETURN; END IF;
 IF s.payer_daily<>2 OR s.origin<>'https://sandbox.tollguard.dev' OR s.admit_until IS NULL
 OR (SELECT count(DISTINCT capability) FROM workloads WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id
     AND credential_hash=s.credential_hash AND revoked_at IS NULL AND writes_enabled AND expires_at>deadline
     AND capability IN ('api','observer','sponsor'))<>3
 OR (SELECT count(*) FROM sponsor_limits WHERE daily=50000 AND
     ((kind='wallet' AND subject=s.sponsor) OR (kind IN ('delegation','merchant') AND subject=s.operator_id||':'||s.merchant_id)))<>3
 THEN RAISE EXCEPTION 'INVALID_PILOT'; END IF;
 UPDATE sponsor_routes SET enabled=true WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id
   AND credential_hash=s.credential_hash AND sponsor=s.sponsor AND mode='managed' AND max_fee=10000 AND NOT enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_SPONSOR'; END IF;
 UPDATE sandbox_routes SET accepting=true,admit_until=deadline WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id;
END $$;
