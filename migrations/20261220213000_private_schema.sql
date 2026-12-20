-- Never serve the payment tables through the public Data API.
CREATE SCHEMA tollguard_private;
REVOKE ALL ON SCHEMA tollguard_private FROM PUBLIC, anon, authenticated, service_role;
DO $$
BEGIN
  IF has_schema_privilege('anon', 'tollguard_private', 'USAGE')
     OR has_schema_privilege('authenticated', 'tollguard_private', 'USAGE')
     OR has_schema_privilege('service_role', 'tollguard_private', 'USAGE') THEN
    RAISE EXCEPTION 'Unexpected access to private schema';
  END IF;
END $$;
