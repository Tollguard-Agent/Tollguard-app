-- Imported offline before the target starts issuing. No live grants or signatures.
CREATE TABLE retired_purchases (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  purchase_id tg_id NOT NULL,
  pay_id tg_id PRIMARY KEY,
  commitment tg_id NOT NULL,
  tx_id tg_id NOT NULL UNIQUE,
  UNIQUE (operator_id,merchant_id,purchase_id)
);
ALTER TABLE retired_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped_retired ON retired_purchases FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM access_grants g WHERE g.operator_id=retired_purchases.operator_id
    AND g.merchant_id=retired_purchases.merchant_id AND g.can_read)
);
GRANT SELECT ON retired_purchases TO tollguard_app;
