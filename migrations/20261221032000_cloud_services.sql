SET LOCAL search_path=tollguard_private,pg_catalog,pg_temp;
-- A finite window for new spending. Observation and delivery survive closure.
ALTER TABLE sandbox_routes ADD COLUMN admit_until timestamptz;
CREATE FUNCTION sandbox_deadline() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM sandbox_routes s WHERE s.operator_id=NEW.operator_id AND s.merchant_id=NEW.merchant_id
   AND s.admit_until<=clock_timestamp()) THEN RAISE EXCEPTION 'SANDBOX_PAUSED'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER admission_deadline BEFORE INSERT ON offers FOR EACH ROW EXECUTE FUNCTION sandbox_deadline();
CREATE TRIGGER sponsorship_deadline BEFORE INSERT ON sponsor_attempts FOR EACH ROW EXECUTE FUNCTION sandbox_deadline();
CREATE TRIGGER signing_deadline BEFORE UPDATE OF state ON sponsor_attempts FOR EACH ROW
 WHEN (NEW.state IN ('signing','broadcasting')) EXECUTE FUNCTION sandbox_deadline();

CREATE FUNCTION public.tg_sandbox_window(p jsonb) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('api'); g jsonb; deadline timestamptz;
BEGIN
 g:=public.tg_sandbox_gate(p);
 IF g?'limited' THEN RETURN g; END IF;
 SELECT admit_until INTO STRICT deadline FROM sandbox_routes WHERE operator_id=w.operator_id
   AND merchant_id=w.merchant_id AND credential_hash=w.credential_hash;
 RETURN g||jsonb_build_object('until',deadline,'accepting',coalesce((g->>'accepting')::boolean AND deadline>clock_timestamp(),false));
END $$;
REVOKE ALL ON FUNCTION public.tg_sandbox_window(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_sandbox_window(jsonb) TO authenticated;

-- Release a read-only check promptly. A different generation cannot cancel a lease.
CREATE FUNCTION public.tg_sponsor_yield(p jsonb) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,tollguard_private,pg_temp AS $$
DECLARE w workloads:=writer('sponsor');
BEGIN
 UPDATE sponsor_attempts SET lease_until=NULL,lease_subject=NULL,next_check=clock_timestamp()+interval '2 seconds'
 WHERE operator_id=w.operator_id AND merchant_id=w.merchant_id AND credential_hash=w.credential_hash
 AND attempt_id=p->>'attemptId' AND generation=(p->>'generation')::integer AND lease_subject=w.subject
 AND lease_until>clock_timestamp() AND state IN ('signing','broadcasting','submitted');
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.tg_sponsor_yield(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.tg_sponsor_yield(jsonb) TO authenticated;

DO $$
DECLARE s sandbox_routes; wallet text:='ST1Z7NA08D626FD7CDF5WZ80T6AH4KG5PCBWHE05K'; n int;
BEGIN
 SELECT * INTO s FROM sandbox_routes WHERE merchant_id='fd6bcfad401f72967a5adc2ef05ffea7c7d61f8b9c2d80ee88ef5f1bfdfcef4d'
 AND operator_id='67849940b96503815af6355425492c000e6de4efb2dd807a60f36d1f45dc0ed4' FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF s.accepting OR EXISTS(SELECT FROM sponsor_attempts WHERE sponsor=s.sponsor) THEN RAISE EXCEPTION 'ACTIVE_ROUTE'; END IF;
 INSERT INTO workloads(subject,capability,operator_id,merchant_id,credential_hash,expires_at,writes_enabled)
 SELECT u.id,b.role_name,s.operator_id,s.merchant_id,s.credential_hash,g.valid_until,true
 FROM auth."user" u JOIN (VALUES
  ('27c19462e751352c2ade7904c1c1d4f5692ce105f9d1e59037b4627ed5535855','sponsor','82591d289ebacd79f3a0bf3ffe52634bceb9c0d06ea9a0475f60466587fc2904'),
  ('deef0cb98a90c17d602f5d5bb8d58b1d5515a0efe036d38e813fd838af1f491d','observer','82591d289ebacd79f3a0bf3ffe52634bceb9c0d06ea9a0475f60466587fc2904'),
  ('275e84df15421665d3ef9468fd1c62888d6dfba86afcd229ac891faf9245552b','sponsor','b4257c69a6721f5ff92657ec03f3a304fccf353ee5e0eb59429a4f39903f8ed5'),
  ('3d90c5a3f4dce78fdb793e09629abd5b6ff4920d6424b16b0df15b9a8efbfd2f','observer','b4257c69a6721f5ff92657ec03f3a304fccf353ee5e0eb59429a4f39903f8ed5')
 ) b(principal,role_name,cred) ON encode(sha256(convert_to(u.id,'UTF8')),'hex')=b.principal AND b.cred=s.credential_hash
 JOIN access_grants g ON g.credential_hash=s.credential_hash;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RETURN; END IF;
 IF n<>2 THEN RAISE EXCEPTION 'INCOMPLETE_BINDING'; END IF;
 INSERT INTO sponsor_limits VALUES('wallet',wallet,50000);
 INSERT INTO sponsor_routes VALUES(s.operator_id,s.merchant_id,s.credential_hash,wallet,'managed',s.merchant_id,10000,false);
 UPDATE resource_policies SET sponsor=wallet WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id AND sponsor=s.sponsor;
 UPDATE sandbox_routes SET sponsor=wallet,admit_until=clock_timestamp() WHERE operator_id=s.operator_id AND merchant_id=s.merchant_id;
END $$;
