-- Reviewed against the exact hosted payslips RPC. Additive: does not delete any data.
BEGIN;
DO $migration$
DECLARE old_def text := pg_get_functiondef('timeax_api.payslips(text,text,text,jsonb)'::regprocedure);
        needle text := $anchor$   IF p_action='assign' THEN$anchor$;
BEGIN
 IF md5(old_def) <> '917099a48c2d7d41e0a837170700d72d'
    OR length(old_def)-length(replace(old_def,needle,'')) <> length(needle)
 THEN RAISE EXCEPTION 'Unexpected Timeax payslips RPC; review before migration'; END IF;
 EXECUTE replace(old_def,needle,$replacement$   IF p_action='delete-draft' THEN
    IF NOT is_owner OR d.assignee_id IS NOT NULL THEN
     RAISE EXCEPTION 'Unassigned agency draft required' USING ERRCODE='42501';
    END IF;
    DELETE FROM timeax_core.payroll_drafts q WHERE q.id=d.id AND q.agency_id=org
      AND q.revision=d.revision AND q.assignee_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM timeax_core.payroll_publications x WHERE x.id=q.id);
    IF NOT FOUND THEN RAISE EXCEPTION 'Refresh draft' USING ERRCODE='23505';END IF;
    result=jsonb_build_object('id',d.id,'deleted',true);
   ELSIF p_action='assign' THEN$replacement$);
 IF encode(sha256(convert_to(pg_get_functiondef('timeax_api.payslips(text,text,text,jsonb)'::regprocedure),'UTF8')),'hex')
    <> '2d22b8aa2ae266a57e4822c98187b611bbc22e6484f8b01ebb44be0e0f94beef' THEN RAISE EXCEPTION 'Unexpected new payslip RPC fingerprint'; END IF;
END
$migration$;
-- The existing private NOLOGIN function owner has a permissive payroll policy.
-- Add a second, restrictive DELETE policy so issued/assigned slips cannot be deleted by it.
CREATE POLICY payroll_delete_unissued_unassigned
 ON timeax_core.payroll_drafts AS RESTRICTIVE FOR DELETE TO timeax_payroll_owner
 USING (assignee_id IS NULL AND NOT EXISTS
  (SELECT 1 FROM timeax_core.payroll_publications pub WHERE pub.id=payroll_drafts.id));
GRANT DELETE ON timeax_core.payroll_drafts TO timeax_payroll_owner;
COMMIT;

