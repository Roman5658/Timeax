-- Add only the request timestamp to the existing scoped pending list.
BEGIN;
DO $patch$
DECLARE fn constant regprocedure:='timeax_core.company_connection_self_service(text,text,text,jsonb)'::regprocedure;
 d text:=pg_get_functiondef(fn);
 a constant text:=$a$'name',o.name,'siteName',s.name$a$;
 b constant text:=$b$'name',o.name,'siteName',s.name,'createdAt',r.created_at$b$;
BEGIN
 IF encode(sha256(convert_to(d,'UTF8')),'hex')<>'9514e76e58437b16f8d06f7b79db92d3679601b056903b9decd17f7f5b5a3bfa'
 OR (SELECT proowner FROM pg_proc WHERE oid=fn)<>'postgres'::regrole
 OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'Unexpected company connection baseline';END IF;
 EXECUTE replace(d,a,b);
 IF encode(sha256(convert_to(pg_get_functiondef(fn),'UTF8')),'hex')<>'9277e320147f4dc9f6b2e69e6af78ebda92ee112bd828887f1728367404b23e5' THEN RAISE EXCEPTION 'Unexpected company connection fingerprint';END IF;
END $patch$;
COMMIT;
