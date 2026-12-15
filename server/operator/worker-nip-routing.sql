-- Apply only after checking the exact deployed inner definitions and ownership.
-- These source-level anchors fail closed; record full pre/post fingerprints for release.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';

DO $edit$
DECLARE
 f regprocedure;
 d text;
 a text;
 b text;
BEGIN
 f:='timeax_core.company_location_candidates(text,boolean)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'a616ed1a0cb35101e6f275d63c91e01ccfec4c10295e9eff9b4c622b776ae456' THEN RAISE EXCEPTION 'Unreviewed branch directory fingerprint'; END IF;
 a:=$old$WHERE r.nip=p_nip AND l.archived_at IS NULL AND l.directory_visible
 AND (p_for_worker AND l.worker_applications_enabled OR NOT p_for_worker AND l.organization_kind='factory')$old$;
 b:=$new$WHERE r.nip=p_nip AND l.archived_at IS NULL
 AND (p_for_worker AND timeax_core.worker_nip_search_enabled(l.organization_id)
  OR NOT p_for_worker AND l.directory_visible AND l.organization_kind='factory')$new$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unreviewed branch directory definition'; END IF;
 EXECUTE replace(d,a,b);

 f:='timeax_core.submit_selected_location_application(text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'df1519a305461fb475a27dd6bd7f416ea4e8fba995f1455af8dc309acb0c224d' THEN RAISE EXCEPTION 'Unreviewed combined application fingerprint'; END IF;
 a:=$old$ WHERE l.organization_id=branch AND l.worksite_id=site AND l.directory_visible AND l.worker_applications_enabled AND l.archived_at IS NULL$old$;
 b:=$new$ WHERE l.organization_id=branch AND l.worksite_id=site AND l.archived_at IS NULL$new$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unreviewed branch application definition'; END IF;
 d:=replace(d,a,b);
 a:=$old$ IF NOT COALESCE(timeax_core.worker_terms_current(p_issuer,p_subject),false) THEN$old$;
 b:=$new$ IF NOT timeax_core.lock_worker_nip_search(branch) THEN
  RAISE EXCEPTION 'Location unavailable' USING ERRCODE='42501';
 END IF;
 IF NOT COALESCE(timeax_core.worker_terms_current(p_issuer,p_subject),false) THEN$new$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unreviewed worker application guard'; END IF;
 EXECUTE replace(d,a,b);

 f:='timeax_core.factory_worker_application(text,text,text,jsonb)'::regprocedure;
 d:=pg_get_functiondef(f);
 IF pg_get_userbyid((SELECT proowner FROM pg_proc WHERE oid=f))<>'postgres'
  OR encode(sha256(convert_to(d,'UTF8')),'hex')<>'4409bafb11ce9bcf8ed218e7eb43cc2958890e2396cea029edced419667f656d' THEN RAISE EXCEPTION 'Unreviewed factory worker application fingerprint'; END IF;
 a:=$old$FROM timeax_core.company_connection_candidates('factory',p_input->>'nip')$old$;
 b:=$new$FROM timeax_core.factory_worker_nip_candidates(p_input->>'nip')$new$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unreviewed factory worker search'; END IF;
 d:=replace(d,a,b);
 a:=$old$IF NOT EXISTS(SELECT 1 FROM timeax_core.company_connection_candidates('factory',v_nip) c WHERE c.org_id=v_factory) THEN$old$;
 b:=$new$IF NOT timeax_core.lock_worker_nip_search(v_factory) OR NOT EXISTS(
 SELECT 1 FROM timeax_core.factory_worker_nip_candidates(v_nip) c WHERE c.org_id=v_factory) THEN$new$;
 IF cardinality(string_to_array(d,a))<>2 THEN RAISE EXCEPTION 'Unreviewed factory worker apply'; END IF;
 EXECUTE replace(d,a,b);
END $edit$;
COMMIT;
