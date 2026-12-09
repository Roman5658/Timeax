-- Recognize only the profile FK whose cascade removes that factory's own address.
BEGIN;
DO $patch$
DECLARE fn constant regprocedure:='timeax_core.admin_test_factory_reset(uuid,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(fn);
 a constant text:=$a$    ('auth.saml_relay_states','FOREIGN KEY (flow_state_id) REFERENCES auth.flow_state(id) ON DELETE CASCADE'),$a$;
 n constant text:=$n$
    ('timeax_core.factory_connection_profiles','FOREIGN KEY (organization_id) REFERENCES timeax_core.organizations(id) ON DELETE CASCADE'),$n$;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'0c006a2d8edff3d4948e8f867b66ef45688883e36b1037c912a76e5f92416318'
   OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
   OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'Unexpected factory reset definition';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conrelid='timeax_core.factory_connection_profiles'::regclass
   AND k.confrelid='timeax_core.organizations'::regclass AND k.contype='f' AND k.confdeltype='c'
   AND pg_get_constraintdef(k.oid)='FOREIGN KEY (organization_id) REFERENCES timeax_core.organizations(id) ON DELETE CASCADE')
  THEN RAISE EXCEPTION 'Unexpected factory profile FK';END IF;
 EXECUTE replace(d,a,a||n);
END $patch$;
COMMIT;
