CREATE TABLE payment_views (
  pay_id tg_id PRIMARY KEY REFERENCES offers ON DELETE CASCADE,
  tx_id tg_id NOT NULL UNIQUE,
  revision bigint NOT NULL,
  settlement text NOT NULL CHECK (settlement IN ('submitted','included','confirmed','reconciling','failed')),
  observed integer NOT NULL CHECK (observed >= 0),
  checked_at timestamptz NOT NULL,
  block_height integer,
  block_hash text,
  cursor_data jsonb NOT NULL,
  reason text,
  incident boolean NOT NULL DEFAULT false
);
CREATE TABLE payment_history (
  pay_id tg_id REFERENCES offers ON DELETE CASCADE,
  revision bigint NOT NULL,
  evidence jsonb NOT NULL,
  PRIMARY KEY(pay_id,revision)
);
CREATE TABLE deliveries (
  pay_id tg_id PRIMARY KEY REFERENCES offers ON DELETE CASCADE,
  tx_id tg_id NOT NULL UNIQUE,
  revision bigint NOT NULL,
  token_hash tg_id NOT NULL,
  outcome text NOT NULL DEFAULT 'reserved' CHECK (outcome IN ('reserved','served','uncertain')),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  FOREIGN KEY(pay_id,revision) REFERENCES payment_history
);
ALTER TABLE payment_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY observe ON payment_views TO tollguard_worker USING (true);
CREATE POLICY read_view ON payment_views FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM offers o WHERE o.pay_id=payment_views.pay_id)
);
CREATE POLICY watch_delivery ON deliveries FOR SELECT TO tollguard_worker USING (true);
CREATE POLICY read_delivery ON deliveries FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM offers o WHERE o.pay_id=deliveries.pay_id)
);
CREATE POLICY reserve ON deliveries FOR INSERT TO tollguard_app WITH CHECK (
  EXISTS (SELECT FROM payment_views v JOIN offers o USING(pay_id)
    JOIN access_grants g USING(operator_id,merchant_id)
    WHERE g.can_issue AND v.pay_id=deliveries.pay_id AND v.tx_id=deliveries.tx_id
    AND v.revision=deliveries.revision AND v.settlement='confirmed' AND NOT v.incident
    AND v.observed >= (o.terms->>'depth')::int
    AND v.checked_at BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp())
);
CREATE POLICY finish ON deliveries FOR UPDATE TO tollguard_app USING (
  outcome='reserved' AND EXISTS (SELECT FROM offers o JOIN access_grants g USING(operator_id,merchant_id)
    WHERE o.pay_id=deliveries.pay_id AND g.can_issue)
) WITH CHECK (outcome IN ('served','uncertain') AND finished_at IS NOT NULL);
GRANT SELECT, INSERT, UPDATE ON payment_views TO tollguard_worker;
GRANT INSERT ON payment_history TO tollguard_worker;
GRANT SELECT(pay_id) ON deliveries TO tollguard_worker;
GRANT SELECT ON payment_views, deliveries TO tollguard_app;
GRANT INSERT(pay_id,tx_id,revision,token_hash), UPDATE(outcome,finished_at) ON deliveries TO tollguard_app;
