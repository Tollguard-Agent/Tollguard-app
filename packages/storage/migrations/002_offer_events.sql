-- Only non-economic work may be retried when a lease expires.
CREATE TABLE offer_events (
  pay_id tg_id PRIMARY KEY REFERENCES offers(pay_id) ON DELETE CASCADE,
  generation integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  completed_at timestamptz
);
ALTER TABLE offer_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible_events ON offer_events FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM offers o WHERE o.pay_id = offer_events.pay_id)
);
CREATE POLICY work_events ON offer_events FOR UPDATE TO tollguard_app USING (
  EXISTS (SELECT FROM access_grants WHERE actor = 'merchant' AND can_issue)
  AND EXISTS (SELECT FROM offers o WHERE o.pay_id = offer_events.pay_id)
);
GRANT SELECT, UPDATE (generation, lease_until, completed_at) ON offer_events TO tollguard_app;

CREATE FUNCTION enqueue_offer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.offer_events(pay_id) VALUES (NEW.pay_id);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION enqueue_offer() FROM PUBLIC;
CREATE TRIGGER on_offer AFTER INSERT ON offers
  FOR EACH ROW EXECUTE FUNCTION enqueue_offer();
