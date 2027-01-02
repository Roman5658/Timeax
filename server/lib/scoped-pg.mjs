import {ENTERPRISE_ROLE,ENTERPRISE_RPC,ENTERPRISE_SQL} from './enterprise-quotes.server.mjs';
import {BILLING_PROFILE_ROLE,BILLING_PROFILE_RPC,BILLING_PROFILE_SQL} from './billing-profile.server.mjs';
import {ISSUED_ARCHIVE_ROLE,ISSUED_ARCHIVE_OWNER,ISSUED_ARCHIVE_RPC,ISSUED_ARCHIVE_SHA} from './issued-archive-amounts.server.mjs';
import {NIP_MANAGE_ROLE,NIP_MANAGE_RPC,PUBLIC_NIP_ROLE,PUBLIC_NIP_RPC} from './public-nip.server.mjs';
import {BRANCH_SIGNUP_ROLE,BRANCH_SIGNUP_RPC} from './company-location-self-signup.server.mjs';
import {LOCATION_ROLE,LOCATION_RPC} from './company-location.server.mjs';
import {SHARED_NFC_ROLE,SHARED_NFC_OWNER,SHARED_NFC_SIGNATURE,SHARED_NFC_SQL} from '../../tools/nfc-stationary-web/shared-timecards-bridge.mjs';
import {WORKER_PROVISIONING_SIGNATURE} from './worker-provisioning.mjs';
import {WORKER_TERMS_ROLE,WORKER_TERMS_SIGNATURE} from './worker-terms.mjs';
import {SESSION_ROLE,SESSION_RPC,PERSISTENT_SESSION_ROLE,PERSISTENT_SESSION_RPC} from './web-session-store.mjs';
import {AGENCY_PROFILE_SIGNATURE} from './agency-profile.mjs';
import {PUSH_SIGNATURE} from './web-push.server.mjs';
import {PAY_NOTICE_SIGNATURE} from './pay-notices.server.mjs';
import {PAY_ESTIMATE_SIGNATURE} from './pay-estimates.server.mjs';
import {INBOX_ROLE,INBOX_SIGNATURE} from './inbox.server.mjs';
import {TEAM_FUNCTION} from './team-workflow.server.mjs';
import {ACCOUNT_ADMIN_SIGNATURE,ACCOUNT_SUPPORT_SIGNATURE} from './account-admin.mjs';
import {OWNER_FUNCTION} from './owner-qa-store.mjs';
import pg from 'pg';
import {LEADER_ACCESS_ROLE,LEADER_ACCESS_OWNER,LEADER_ACCESS_RPC} from './leader-access.server.mjs';
import {FACTORY_PROFILE_ROLE,FACTORY_PROFILE_OWNER,FACTORY_PROFILE_RPC} from './factory-profile.server.mjs';
import {INTEGRATED_FUNCTIONS} from './integrated.contract.mjs';
import {WORKSPACE_FUNCTIONS,WORKSPACE_ROLE} from './workspace-read.contract.mjs';
import {X509Certificate} from 'node:crypto';
import {checkServerIdentity} from 'node:tls';
import {ENROLLMENT_SIGNATURES} from './enrollment-rpc-store.mjs';
const HOST=/^aws-[0-9]{1,4}-eu-central-1\.pooler\.supabase\.com$/;
// Exact relation-ACL predicate from delivered DDL lines 376-409.
// Only genuine inaccessible pg_stat_statements views with the exact managed ACL qualify.
export const RELATION_AUTHORITY_SQL=String.raw`NOT EXISTS (
 WITH context AS (
  SELECT (SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user) AS role,
   (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='dashboard_user') AS dashboard,
   ARRAY['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[] AS dashboard_privileges
 )
 SELECT 1 FROM context CROSS JOIN pg_catalog.pg_namespace n
 JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid
 WHERE n.nspname NOT IN('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'
 AND CASE
          WHEN c.relkind='v' AND n.nspname='extensions'
            AND c.relname IN ('pg_stat_statements','pg_stat_statements_info')
            AND NOT pg_catalog.has_schema_privilege(role,n.oid,'USAGE')
            AND EXISTS (SELECT 1 FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid
                WHERE d.classid='pg_catalog.pg_class'::pg_catalog.regclass AND d.objid=c.oid AND d.objsubid=0
                  AND d.refclassid='pg_catalog.pg_extension'::pg_catalog.regclass AND d.refobjsubid=0
                  AND d.deptype='e' AND e.extname='pg_stat_statements' AND e.extnamespace=n.oid)
            AND EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) a
                         WHERE a.grantee=0 AND a.grantor=c.relowner
                           AND a.privilege_type='SELECT' AND NOT a.is_grantable)
            AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) a WHERE a.grantee<>c.relowner
                  AND NOT (a.grantor=c.relowner AND NOT a.is_grantable AND
                    ((a.grantee=0 AND a.privilege_type='SELECT') OR
                     (dashboard IS NOT NULL AND a.grantee=dashboard AND a.privilege_type=ANY(dashboard_privileges)))))
            AND (
              NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) a WHERE a.grantee<>c.relowner AND a.grantee<>0)
              OR (dashboard IS NOT NULL
                  AND NOT pg_catalog.pg_has_role(role,dashboard,'MEMBER')
                  AND NOT pg_catalog.pg_has_role(role,dashboard,'USAGE')
                  AND (SELECT pg_catalog.array_agg(a.privilege_type ORDER BY a.privilege_type COLLATE "C")
                       FROM pg_catalog.aclexplode(c.relacl) a WHERE a.grantee=dashboard) = dashboard_privileges)
            )
            AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute att
                              CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
                              WHERE att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped AND a.grantee<>c.relowner)
            AND NOT pg_catalog.has_table_privilege(role,c.oid,
                  'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN,SELECT WITH GRANT OPTION')
            THEN false
          -- Supabase pg_cron adds ambient relation ACLs even though no application
          -- login can enter its namespace. Pin only these managed objects; a
          -- schema grant, an ACL change, or a replacement object fails closed.
          WHEN n.nspname='cron' AND NOT pg_catalog.has_schema_privilege(role,n.oid,'USAGE,CREATE')
            AND n.nspacl::text='{supabase_admin=UC/supabase_admin,postgres=U*/supabase_admin}'
            AND pg_catalog.pg_get_userbyid(n.nspowner)='supabase_admin' AND c.relowner=n.nspowner
            AND (CASE
              WHEN c.relkind='S' AND c.relname IN ('jobid_seq','runid_seq') THEN c.relacl::text='{supabase_admin=rwU/supabase_admin,=r/supabase_admin}'
              WHEN c.relkind='r' AND c.relname='job' THEN c.relacl::text='{supabase_admin=arwdDxtm/supabase_admin,=r/supabase_admin,postgres=r*/supabase_admin}' AND c.relrowsecurity
              WHEN c.relkind='r' AND c.relname='job_run_details' THEN c.relacl::text='{supabase_admin=arwdDxtm/supabase_admin,=rd/supabase_admin,postgres=a*r*w*d*D*x*m*/supabase_admin}' AND c.relrowsecurity
              ELSE false END)
            AND EXISTS (SELECT 1 FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid
                WHERE d.classid='pg_catalog.pg_class'::pg_catalog.regclass AND d.objid=c.oid AND d.objsubid=0
                  AND d.deptype='e' AND e.extname='pg_cron' AND e.extversion='1.6.4'
                  AND e.extowner=c.relowner AND e.extnamespace='pg_catalog'::pg_catalog.regnamespace)
            AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute att
                            WHERE att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped AND att.attacl IS NOT NULL)
            THEN false
          WHEN c.relkind='S' THEN pg_catalog.has_sequence_privilege(role,c.oid,'USAGE,SELECT,UPDATE')
          WHEN c.relkind IN ('r','p','v','m','f') THEN pg_catalog.has_table_privilege(role,c.oid,
            'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR
            pg_catalog.has_any_column_privilege(role,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
          ELSE false END
)`;

export const ROLE_CHECK_SQL=String.raw`
SELECT (
 current_database()='postgres' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
 AND current_user::text=$1 AND session_user::text=$1
 AND EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=current_user AND r.rolcanlogin
  AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication)
  AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid))
 AND NOT has_database_privilege(current_user,current_database(),'CREATE')
 AND has_schema_privilege(current_user,$2,'USAGE')
 AND NOT has_schema_privilege(current_user,$2,'CREATE, USAGE WITH GRANT OPTION')
 AND NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE (n.nspname IN('timeax_enrollment_private','timeax_core') OR n.nspname IN('timeax_api','timeax_enrollment_rpc') AND n.nspname<>$2)
  AND has_schema_privilege(current_user,n.oid,'USAGE,CREATE'))
 AND NOT EXISTS(SELECT 1 FROM pg_namespace n JOIN pg_proc p ON p.pronamespace=n.oid
  WHERE n.nspname IN('timeax_api','timeax_enrollment_rpc') AND has_function_privilege(current_user,p.oid,'EXECUTE')
  AND NOT (n.nspname||'.'||p.proname||'('||replace(oidvectortypes(p.proargtypes),' ','')||')'=ANY($3::text[])))
 AND ${RELATION_AUTHORITY_SQL}
) AS ok`;

export const FUNCTION_CHECK_SQL=String.raw`
SELECT n.nspname||'.'||p.proname||'('||replace(oidvectortypes(p.proargtypes),' ','')||')' AS signature,
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') AS definition_sha256,pg_get_userbyid(p.proowner) AS owner,
 p.prosecdef,p.proconfig,has_function_privilege(current_user,p.oid,'EXECUTE') AS allowed,
 has_function_privilege(current_user,p.oid,'EXECUTE WITH GRANT OPTION') AS grantable
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname||'.'||p.proname||'('||replace(oidvectortypes(p.proargtypes),' ','')||')'=ANY($1::text[])`;

// Keep both catalog checks on every operation, but perform them in one
// network round trip and in one database snapshot. Domain SQL remains separate.
export const PREFLIGHT_SQL='WITH gate AS MATERIALIZED ('+ROLE_CHECK_SQL+
 '), rpc AS MATERIALIZED ('+FUNCTION_CHECK_SQL.replace('$1::text[]','$3::text[]')+
 ') SELECT gate.ok, COALESCE((SELECT pg_catalog.json_agg(rpc) FROM rpc),\'[]\'::json) AS functions FROM gate';

const ENROLLMENT_FUNCTIONS=new Set([...ENROLLMENT_SIGNATURES.web,...ENROLLMENT_SIGNATURES.hook]);
const WORKSPACE_READ_FUNCTIONS=new Set(WORKSPACE_FUNCTIONS.map(f=>f.signature));
const PENDING_FUNCTIONS=new Set(['timeax_api.self_service_agency(text,text,text,text)','timeax_api.request_agency_registration(text,text,text,text)','timeax_api.my_agency_registration(text,text)']);
// NFC lanes remain separate and each is permitted exactly its own RPC.
const NFC_RPC_LANES=new Map([
 ['timeax_nfc_calendar_login',['timeax_api.nfc_calendar(text,uuid,text,text,jsonb)','timeax_nfc_calendar_owner']],
 ['timeax_stationary_settings_login',['timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb)','timeax_stationary_registry_owner']],
 ['timeax_stationary_pair_login',['timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)','timeax_stationary_registry_owner']],
 ['timeax_stationary_read_login',['timeax_api.stationary_active_envelope(text)','timeax_stationary_registry_owner']],
 ['timeax_owner_nfc_cancel_login',['timeax_api.admin_cancel_nfc(text,uuid,text,text,uuid,jsonb)','postgres']],
]);
const NFC_RPC_SIGNATURES=new Set(Array.from(NFC_RPC_LANES.values(),([signature])=>signature));
export function isApprovedRpcOwner(signature,owner,role){
 if(role===ENTERPRISE_ROLE||signature===ENTERPRISE_RPC)return role===ENTERPRISE_ROLE&&signature===ENTERPRISE_RPC&&owner==='postgres';
 if(role===BILLING_PROFILE_ROLE||signature===BILLING_PROFILE_RPC)return role===BILLING_PROFILE_ROLE&&signature===BILLING_PROFILE_RPC&&owner==='postgres';
 if(role===ISSUED_ARCHIVE_ROLE||signature===ISSUED_ARCHIVE_RPC)return role===ISSUED_ARCHIVE_ROLE&&owner===ISSUED_ARCHIVE_OWNER&&signature===ISSUED_ARCHIVE_RPC;
 if(role===NIP_MANAGE_ROLE||signature===NIP_MANAGE_RPC)return role===NIP_MANAGE_ROLE&&signature===NIP_MANAGE_RPC&&owner==='postgres';
 if(role===PUBLIC_NIP_ROLE||signature===PUBLIC_NIP_RPC)return role===PUBLIC_NIP_ROLE&&signature===PUBLIC_NIP_RPC&&owner==='postgres';
 if(role===BRANCH_SIGNUP_ROLE||signature===BRANCH_SIGNUP_RPC)return role===BRANCH_SIGNUP_ROLE&&signature===BRANCH_SIGNUP_RPC&&owner==='postgres';
 if(role===LOCATION_ROLE||signature===LOCATION_RPC)return role===LOCATION_ROLE&&signature===LOCATION_RPC&&owner==='postgres';
 if(role===FACTORY_PROFILE_ROLE||signature===FACTORY_PROFILE_RPC)
  return role===FACTORY_PROFILE_ROLE&&signature===FACTORY_PROFILE_RPC&&owner===FACTORY_PROFILE_OWNER;
 if(role===LEADER_ACCESS_ROLE||signature===LEADER_ACCESS_RPC)return role===LEADER_ACCESS_ROLE&&signature===LEADER_ACCESS_RPC&&owner===LEADER_ACCESS_OWNER;
 const nfc=NFC_RPC_LANES.get(role);
 if(nfc||NFC_RPC_SIGNATURES.has(signature))return nfc?.[0]===signature&&nfc?.[1]===owner;
 return ENROLLMENT_FUNCTIONS.has(signature)?owner==='timeax_enrollment_owner'
  :(signature===TEAM_FUNCTION.signature&&owner===TEAM_FUNCTION.owner)||(signature===OWNER_FUNCTION.signature&&owner===OWNER_FUNCTION.owner)||INTEGRATED_FUNCTIONS.some(f=>f.signature===signature&&f.owner===owner)||(signature===PAY_NOTICE_SIGNATURE||signature===PAY_ESTIMATE_SIGNATURE||signature===INBOX_SIGNATURE||signature===PUSH_SIGNATURE||signature===WORKER_PROVISIONING_SIGNATURE||signature===WORKER_TERMS_SIGNATURE||signature===SESSION_RPC||signature===PERSISTENT_SESSION_RPC||signature===AGENCY_PROFILE_SIGNATURE||signature===ACCOUNT_ADMIN_SIGNATURE||signature===ACCOUNT_SUPPORT_SIGNATURE||PENDING_FUNCTIONS.has(signature)||WORKSPACE_READ_FUNCTIONS.has(signature))&&owner==='postgres';
}

/* Reviewed exact definition transitions keep existing lanes available while
 * the corresponding additive migrations are activated after the app deploy. */
function rpcFingerprintMatches(expected,digest){
 // Hash the same UTF-8 pg_get_functiondef bytes on PostgreSQL, rather than
 // transfer the full definition to Node for every uncached security check.
 // Still check the exact allowlisted digest on every operation.
 if(typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest))return false;
 return rpcDigestMatches(expected,digest);
}
function rpcDigestMatches(expected,digest){
 if(digest===expected.sha256)return true;
 const transitions={
  [LEADER_ACCESS_RPC]:[
   ['710be4928926f5ecf6694b1f45f18e59937ea658707ae5d4fe0ea7207cf636db','4e0a21938e80dbf4bd5d9042f62b8a5209b02248e15dd6a5544806a153a1cc12'],
  ],
  'timeax_api.factory_registration(text,text,text,jsonb)':['5a4e97f3cbf10ac9a90be3fe892f5baca3566072824e0a2e1a5f7db14511e3b4','80b228f9e3ef354f7e2aff1ece4ca92ff5059db59ff624fb63a9c645970991d7'],
  'timeax_api.payslips(text,text,text,jsonb)':['746c84a4e316d98af92d73a7b92bdefdab24c3bdd0c4c53a25835316ec2ca57c','2d22b8aa2ae266a57e4822c98187b611bbc22e6484f8b01ebb44be0e0f94beef'],
  'timeax_api.timecards(text,text,text,jsonb)':['4029f751f4ab0d6920b578a38485455d7ef5b3f351bc3d445e0b4fb53bbe78e3','168278948547d33033c00de1cd3d88ee91788780904cdf96c485403be1773361'],
  [PUSH_SIGNATURE]:['e3541d6fb0be3ac5c30fa99d50fcde449b93bac69cecb44a049e32d394d4188f','c94ef33a0a9ecb9f1e2ff1bc1199b76d8f7b9ed97d66c2b1e54ab4e7f33b548c'],
  [INBOX_SIGNATURE]:['e69f5e968803ecf74e5a1c2748603e42a8ccce73e6562839d2f01ff3d5ac425a','1d3cf474b619e7205682c6211313d43c998068f9da7cf4f322a27c6dcbdd4923'],
  [WORKER_PROVISIONING_SIGNATURE]:['60e0d2a0cf091e454f8baa60777895c4de14a81d19ea97d837de5e8902f7a878','27ecd91ddddf38cebcde7f1bd1ead78a834582f37b43f1275779dc6ec78b0f56'],
  'timeax_api.team_workflow(text,text,text,jsonb,jsonb)':['bc946a1d445103b82b39512e08afaf73545fe3d29b7b30ad671bc418a54f9fa2','c8d09a03067adccecffc7bfd1ff41eb10d1a80553ec2a637ca831664b053d721'],
  'timeax_api.account_lifecycle(text,text,text,jsonb)':['185ca20355303ae01801381d4e5a41e255991120625bf92debf17050e293326f','32b4f1d0453723efc0da00786e95447317e22ee4099b8a0716fad85834d0f065'],
  'timeax_api.admin_accounts(text,uuid,text)':['cf35ca8dbd41a359faf6a21e6213561f2db5034da95fdc6a549858c1fcaf687d','a7e7dbc7082807254586c8d2d12d1db31a685b00fd769e3c127be937ec18e203'],
 };
 // Exact bridge update for scoped missing NFC end reviews.
 if(expected.signature===SHARED_NFC_SIGNATURE
    &&expected.sha256==='30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9'
    &&digest==='13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e')return true;
 // Exact additive offline NFC bridge transition; compatibility build must
 // precede the database migration so the normal online lane remains available.
 if(expected.signature===SHARED_NFC_SIGNATURE
    &&['30cf8826951c6ccd6f35889e8b439136becf67014697be173e4d57d2247aeac9','13e1acff6d53de2dc59aa8d7f36964bb54fceea972c916b160819cf73f70014e'].includes(expected.sha256)
    &&digest==='5202c5692b9fed03e5ab4942feab836811d4eec7cfde118d7c3b96530d7da824')return true;
 // A new monthly-factory draft method does not alter issuance or worker paging.
 if(expected.signature==='timeax_api.payslips(text,text,text,jsonb)'
    &&(transitions[expected.signature].includes(expected.sha256)||expected.sha256==='6ed8ae63c58c7a52ce94bc37af06970489c2adffc99287d7d99a818d061c421d')
    &&digest==='b0e7acd39fbd31bf737ddc558dfcb03621c98da570f37c7ab0368d2ee969a168')return true;
 // Staff page summaries and the exact selected-period read retain the existing payroll write lane.
 if(expected.signature==='timeax_api.payslips(text,text,text,jsonb)'
    &&[...transitions[expected.signature],'6ed8ae63c58c7a52ce94bc37af06970489c2adffc99287d7d99a818d061c421d','b0e7acd39fbd31bf737ddc558dfcb03621c98da570f37c7ab0368d2ee969a168'].includes(expected.sha256)
    &&digest==='e609fcbc212532dbbdb6b540fef39f6bde35f05643794f5a617cc02aa394e091')return true;
 // Scoped absence recipients and the company routing preference.
 if(expected.signature===TEAM_FUNCTION.signature&&
    [...transitions[expected.signature],'665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0'].includes(expected.sha256)
    &&digest==='fb4017d9b033a8043881d34963c5b9bd0d1dc9e6d703228c3d9f38a088e20864')return true;
 // Worker publication paging preserves the exact payroll authorization and write paths.
 if(expected.signature==='timeax_api.payslips(text,text,text,jsonb)'
    &&transitions[expected.signature].includes(expected.sha256)
    &&digest==='6ed8ae63c58c7a52ce94bc37af06970489c2adffc99287d7d99a818d061c421d')return true;
 if(expected.signature===PUSH_SIGNATURE&&transitions[PUSH_SIGNATURE].includes(expected.sha256)
    &&digest==='9ad305c01ce277602f8ebf62aad5e2ff8611fc580f5ea0c64715cc1fc56b2fd5')return true;
 // The worker disposition migration only enables inbox state for the member's own completed factory notices.
 if(expected.signature===INBOX_SIGNATURE&&transitions[INBOX_SIGNATURE].concat('22dece66b9ca28a0afcc34761ff171114ec0e3ee261cf0211392df0adf7ee650').includes(expected.sha256)
    &&digest==='fc9b452130e42612e9dc5d5434db9fa534dcb62e5f99f66cf742283940659a3c')return true;
 if(expected.signature===INBOX_SIGNATURE&&transitions[INBOX_SIGNATURE].includes(expected.sha256)
    &&digest==='9e69b5a6d99a7feec166205950b28ea70a1f2063bcfd0cc55529fde14a36db50')return true;
 if(expected.signature===PUSH_SIGNATURE&&[...transitions[PUSH_SIGNATURE],'9ad305c01ce277602f8ebf62aad5e2ff8611fc580f5ea0c64715cc1fc56b2fd5'].includes(expected.sha256)
    &&digest==='616181a3ef8ae5087c43748ad3d4787b1a4f8d6cfda9f85505b4b6adda7925ee')return true;
 // Worker shift edit migration changes only the reviewed timecards definition.
 if(expected.signature==='timeax_api.timecards(text,text,text,jsonb)'&&transitions[expected.signature].includes(expected.sha256)
    &&digest==='d53eea7c5e48b9b1e02c9b261061a810b041dd106773a6fa4afea47274718981')return true;
 // These reviewed cancellation definitions are the only allowable transition from existing timecard pins.
 if(expected.signature==='timeax_api.timecards(text,text,text,jsonb)'
    &&(transitions[expected.signature].includes(expected.sha256)||expected.sha256==='d53eea7c5e48b9b1e02c9b261061a810b041dd106773a6fa4afea47274718981')
    &&digest==='7e6c14ca062abc94385f5f6df04cec3fe40d9af997ac43334932aa9a3400f04d')return true;
 // Worker self-cancellation adds an exact reviewed NFC/manual transition; legacy and new versions coexist during rollout.
 if(expected.signature==='timeax_api.timecards(text,text,text,jsonb)'
    &&(transitions[expected.signature].includes(expected.sha256)||['d53eea7c5e48b9b1e02c9b261061a810b041dd106773a6fa4afea47274718981','7e6c14ca062abc94385f5f6df04cec3fe40d9af997ac43334932aa9a3400f04d'].includes(expected.sha256))
    &&digest==='ad9456326db2c17bd7cb04af08741dda791342c27c9a2355ad9064d4c19cceea')return true;
 // Agency archive reads only: explicit live context and bounded tenant-owned archive summaries.
 if(expected.signature==='timeax_api.timecards(text,text,text,jsonb)'
    &&(transitions[expected.signature].includes(expected.sha256)||['d53eea7c5e48b9b1e02c9b261061a810b041dd106773a6fa4afea47274718981','7e6c14ca062abc94385f5f6df04cec3fe40d9af997ac43334932aa9a3400f04d','ad9456326db2c17bd7cb04af08741dda791342c27c9a2355ad9064d4c19cceea'].includes(expected.sha256))
    &&digest==='3dbb898600debed64015a6a16b870288193c6eeda62e00af357f900bcb3aefb3')return true;
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&expected.sha256==='7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e'
    &&digest==='cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b')return true;
 // Factory roster read adds only approved placements on the administrator's own sites.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b'].includes(expected.sha256)
    &&digest==='b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34')return true;
 // Factory-admin scheduling is limited to the exact reviewed Team RPC.
 if(expected.signature===TEAM_FUNCTION.signature
    &&(transitions[expected.signature].includes(expected.sha256)||expected.sha256==='2fbd0a0d6df84fbf5c2e6a6332e1398d9ca23df5d2ff560fb40822388c2982cc')
    &&digest==='3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc')return true;
 // Factory/agency attendance projection, read-only and limited to a verified site placement.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9e7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34'].includes(expected.sha256)
    &&digest==='30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f')return true;
 // Team adds names to authorized contacts and filters the foreman outbox by live scope.
 if(expected.signature===TEAM_FUNCTION.signature
    &&(transitions[expected.signature].includes(expected.sha256)||['2fbd0a0d6df84fbf5c2e6a6332e1398d9ca23df5d2ff560fb40822388c2982cc','3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc'].includes(expected.sha256))
    &&digest==='4be7389f767d3f50e1ccc362461f25d3b4d142fe90041212408c66cef3908f32')return true;
 // The agency scheduling migration preserves Team access and only adds scoped schedule writes.
 if(expected.signature===TEAM_FUNCTION.signature&&transitions[expected.signature].includes(expected.sha256)
    &&digest==='2fbd0a0d6df84fbf5c2e6a6332e1398d9ca23df5d2ff560fb40822388c2982cc')return true;
 // Dormant fixture reset, enabled only by both the owner-lane flag and an expiring exact marker.
 if(expected.signature===ACCOUNT_ADMIN_SIGNATURE
    &&['cf35ca8dbd41a359faf6a21e6213561f2db5034da95fdc6a549858c1fcaf687d','a7e7dbc7082807254586c8d2d12d1db31a685b00fd769e3c127be937ec18e203','a8c1d03771645b0bfe6ea13d0b67360aa614011aaab63f17d2e0610582eb9d81'].includes(expected.sha256)
    &&digest==='db408f9185ad5b3e4ec1107890ee3ff78407521827835172a3e2a839a6d80607')return true;
 // A single reviewed transition keeps existing factory requests live during the directory rollout.
 if(expected.signature==='timeax_api.factory_setup(text,text,text,jsonb)'
    &&expected.sha256==='d1388d82d981d090ecc87cae8540ffe096d6e6ff2c767b620dbc13826da944bd'
    &&digest==='a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c')return true;
 // Foreman roster and exact name visibility rollout; no other definitions accepted.
 if(expected.signature==='timeax_api.factory_setup(text,text,text,jsonb)'
    &&['d1388d82d981d090ecc87cae8540ffe096d6e6ff2c767b620dbc13826da944bd','a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c'].includes(expected.sha256)
    &&digest==='e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946')return true;
 if(expected.signature==='timeax_api.member_names(text,text,text,jsonb)'
    &&expected.sha256==='74fc8bdbc54f7ecfe6441b118f4143263b66259a4e4d9906a68bb7a7ef512253'
    &&digest==='08306549b2446401a93846149d170cfc9557d6dbd0404f7f28f7696b306026cd')return true;
 // Scoped foreman timekeeping preserves the established lane during the reviewed rollout.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f'].includes(expected.sha256)
    &&digest==='c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951')return true;
 // Connected manual shift cancellation/edit rollout: accept only this reviewed exact successor.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951'].includes(expected.sha256)
    &&digest==='70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235')return true;
 // Early and annotated manual self-entry; retain prior reviewed versions.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235'].includes(expected.sha256)
    &&digest==='eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63')return true;
 // Foreman correction and placement transitions are limited to this exact reviewed successor.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63'].includes(expected.sha256)
    &&digest==='b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47')return true;
 // A worker can request review of their own completed NFC shift without editing evidence.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47'].includes(expected.sha256)
    &&digest==='5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd')return true;
 // Exact foreman timesheet selections remain under the reviewed factory write contract.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd'].includes(expected.sha256)
    &&digest==='70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4')return true;
 // Authorized rollout of per-foreman NFC presence: both pinned RPCs stay fail-closed.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4'].includes(expected.sha256))return true;
 if(expected.signature==='timeax_api.nfc_calendar(text,uuid,text,text,jsonb)'&&expected.sha256==='474bf30eb37297509ad9e9bb2667708880ddfcb25391bc24f90c6634e05128f4'&&digest==='c8b07c236f6863c07b7baddae7a20ed41ce558c6852eaa45791db5b37f0d4f71')return true;
 // Approved new factory receipts: accept this single reviewed successor and its known deployment baselines.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818'
    &&['7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4','7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'].includes(expected.sha256))return true;
 // Explicit NFC/observed-hours choice on the existing shift.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835'
    &&['6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818','7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4','7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'].includes(expected.sha256))return true;
 // Explicit worker review decisions on the existing connected shift.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6'
    &&['c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835','6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818','7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4','7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'].includes(expected.sha256))return true;
 // Foreman-confirmed attendance and review on the same scoped lane.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='6720a9df655e7ffbf9754a540097337aa4fcfc5585fa1aa621cdd09b16c52a93'
    &&['1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6','c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835','6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818','7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4','7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'].includes(expected.sha256))return true;
 // Agency actual hours reviewed at the existing approval boundary.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='a0ef0a0f389c337b91433611ce32c7bf34b02bef44d0f91ae92cc70775d9ae21'
    &&['6720a9df655e7ffbf9754a540097337aa4fcfc5585fa1aa621cdd09b16c52a93','1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6','c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835','6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818','7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4','7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'].includes(expected.sha256))return true;
 const factoryHistoryOldFps=['a0ef0a0f389c337b91433611ce32c7bf34b02bef44d0f91ae92cc70775d9ae21','6720a9df655e7ffbf9754a540097337aa4fcfc5585fa1aa621cdd09b16c52a93','1b673cd4d1070db4c556586476adc01fe74abb73601b0b1376c9befb6c37b0e6','c0425eb248196e698d06d413381a499cc4df625b279e03f597b69114aff80835','6e6a748e3bf9a329d3bb1f0ddfa79e9c52125b22471bfaeec4b22625eec9e818','7cdb3a7a23d9ef27e97215f4ecbc22c9f1009dd2c5a97b38a5200ddb43a6ef1e','cff4375b875872e62c8095e19474838cbb86f92240bf9d7e72054b6723d1bd5b','b219845771a5070c01660eb1eec8776d6a82a0c35dfba7843ec7936521f78d34','30407f1c43f0fa16a40abc88204c6fcb2037fb969baae712ea0823b029cf3d6f','c631e34d438f9e3b160592cecd94d1482b2cd0fb0ba731f1c4635ccdddc5d951','70564b20084aa03df868197683e7c60a725eb55fecb25bc5819c87cf1f66f235','eee01e3ddbff2dd8563b110fce6a269342ee89c170e417fe21dbc40602a21a63','b35b4de51123724c966b5017b5f63be9aff4f131025b3d9692fe9b430e3c2e47','5060c0ca4c37855c0bc49e36565162d55dcaf71b2d2b0679bd00c4073d8daabd','70ec534258e2817006c93f83d1667ae936131bf4f431ba3b9e79714a862f99d4','7fe96ed64909af88bdf9a18cea7ffccd41e23554be43be26c09a91e3e2017353'];
 // Fixed-page factory receipt history/complete month, followed by own-worker shift history.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&((digest==='3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda'&&factoryHistoryOldFps.includes(expected.sha256))
      ||(digest==='e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99'&&[...factoryHistoryOldFps,'3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda'].includes(expected.sha256))))return true;
 // Pending factory timecard return follows the reviewed paged factory workspace RPC.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='a21cbc11d469c6179aab37e64c4398c7a4817e59bbd4cd25dac8170705a62dd3'
    &&[...factoryHistoryOldFps,'3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda','e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99'].includes(expected.sha256))return true;
 // Agency-only site report archive does not alter canonical payroll.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&digest==='64be99398d235b538af6c90c567c0892e790406fa091b64c92d1eb8ff1801e84'
    &&[...factoryHistoryOldFps,'3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda','e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99','a21cbc11d469c6179aab37e64c4398c7a4817e59bbd4cd25dac8170705a62dd3'].includes(expected.sha256))return true;
 // Direct factory staff runs through its independent data and authorization branch.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'
    &&['0054f9f14a33ae81a57eabb4099f20f59e9cdd6430e90f554fa0c21448189e20','ab71e94e81b21d3f78f514af95185bc070363c761d233c3cb72de35e52fc39bf','977ff5cea712fc6dfa9cf5d0a74e4a7ffddc86bd8370a3ffd4b359f5823cf225'].includes(digest)
    &&(factoryHistoryOldFps.includes(expected.sha256)||['0054f9f14a33ae81a57eabb4099f20f59e9cdd6430e90f554fa0c21448189e20','3ab06d9fac7358ce9cd1c3abb75272fd55014a9ff52d510567a58be113a5cfda','e42dda16f6ab043fbb3a9ca70c703ed5875a85a52565878465c5fca19dee2e99','a21cbc11d469c6179aab37e64c4398c7a4817e59bbd4cd25dac8170705a62dd3','64be99398d235b538af6c90c567c0892e790406fa091b64c92d1eb8ff1801e84'].includes(expected.sha256)))return true;
 // Email-bound named worker invites are additive to legacy factory invites.
 if(expected.signature==='timeax_api.factory_registration(text,text,text,jsonb)'
    &&transitions[expected.signature].includes(expected.sha256)
    &&digest==='1b252d3ab4238354a57b542ed749a664a3f7e731172d15e4a4c474725702e557')return true;
 // Grouped scheduling adds metadata to owned plans and their existing role-scoped reads.
 if(expected.signature===TEAM_FUNCTION.signature
    &&(transitions[expected.signature].includes(expected.sha256)||['2fbd0a0d6df84fbf5c2e6a6332e1398d9ca23df5d2ff560fb40822388c2982cc','3e1de17cad9d2b41a0e18928d1fe76e12589034cffcc80eea06458c8404afdbc','4be7389f767d3f50e1ccc362461f25d3b4d142fe90041212408c66cef3908f32'].includes(expected.sha256))
    &&['902a87b644ea3c0a9819a32efc92e0029fb39834a70e489a993f0289374622b4','665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0'].includes(digest))return true;
 if(expected.signature===TEAM_FUNCTION.signature&&expected.sha256==='902a87b644ea3c0a9819a32efc92e0029fb39834a70e489a993f0289374622b4'
    &&digest==='665e6ec0ad69446b1eec716d056cb3ac578bc161b71632076e8134ec55439de0')return true;
 if(expected.signature==='timeax_api.factory_setup(text,text,text,jsonb)'
    &&['d1388d82d981d090ecc87cae8540ffe096d6e6ff2c767b620dbc13826da944bd','a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c','e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946'].includes(expected.sha256)
    &&['441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d','d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3'].includes(digest))return true;
 if(expected.signature==='timeax_api.factory_setup(text,text,text,jsonb)'
    &&expected.sha256==='441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d'
    &&digest==='d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3')return true;
 if(expected.signature==='timeax_api.factory_setup(text,text,text,jsonb)'
    &&['d1388d82d981d090ecc87cae8540ffe096d6e6ff2c767b620dbc13826da944bd','a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c','e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946','441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d','d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3'].includes(expected.sha256)
    &&digest==='852c22b19a51573a275fdc9a0d700a356d631c945fabb214256bf76fa03a5e7c')return true;
 if(expected.signature==='timeax_api.factory_setup(text,text,text,jsonb)'
    &&['d1388d82d981d090ecc87cae8540ffe096d6e6ff2c767b620dbc13826da944bd','a1f0d65f155398458e0995c035f1457a406d9eb5ed434daa42a24e0e92ff032c','e9381890305eeddb50e64328c6fcde6257e4af4062ca7ef123fbf12e598fd946','441ceb6f9dbabc408feb07743f901d190c6c9d46292be0cd4e0a3a96f0ccd80d','d39873bf995423dd18e3678df97f0a83d3f1c638bdcff8422ced1560b9952cd3','852c22b19a51573a275fdc9a0d700a356d631c945fabb214256bf76fa03a5e7c'].includes(expected.sha256)
    &&digest==='fba15cd02b34954d416921fde082397cf740291d4fef8a9185095a1d4deceece')return true;
 // Staff cancellation: pin exact successors and reuse the audited predecessor's configured pins.
 if(expected.signature==='timeax_api.timecards(text,text,text,jsonb)'&&digest==='a8b0952d4ccd4fa338c13f80163ab1302d1197236e1fcfa367cb8a0de3eb5689')
  return rpcDigestMatches(expected,'3dbb898600debed64015a6a16b870288193c6eeda62e00af357f900bcb3aefb3');
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'&&digest==='9f1ce590c8d0b808bcdf527d2dd1acda0992e9f421b4fcbec2760cabf7cae25d')
  return rpcDigestMatches(expected,'977ff5cea712fc6dfa9cf5d0a74e4a7ffddc86bd8370a3ffd4b359f5823cf225');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='8e667701f81efd4d52a42b7a8dee2b11824cf82783303342ee1eba70333d21f4')
  return rpcDigestMatches(expected,'fdaf0961f8c1a5759829c84fb7507e908c1c3b9a93955d4976d9b666146ffb22');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='fdaf0961f8c1a5759829c84fb7507e908c1c3b9a93955d4976d9b666146ffb22')
  return rpcDigestMatches(expected,'09f62b4b505b815390aeff16ac338095a497853d43869cc89f21b689d6f0180a');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='09f62b4b505b815390aeff16ac338095a497853d43869cc89f21b689d6f0180a')
  return rpcDigestMatches(expected,'fb4017d9b033a8043881d34963c5b9bd0d1dc9e6d703228c3d9f38a088e20864');
 // Monthly context successor: identical authorization and restricted dates only.
 if(expected.signature==='timeax_api.timecards(text,text,text,jsonb)'&&digest==='716a3f01f37b56bdecbeb4c22462f1fe73c34d25e828a283b02c4662aab5d739')
  return rpcDigestMatches(expected,'a8b0952d4ccd4fa338c13f80163ab1302d1197236e1fcfa367cb8a0de3eb5689');
 // Monthly context successor: identical authorization and restricted dates only.
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'&&digest==='ec6df98a1797d0c780874f64e9efdde5500850a998e56e699e839d2b8ea572b5')
  return rpcDigestMatches(expected,'9f1ce590c8d0b808bcdf527d2dd1acda0992e9f421b4fcbec2760cabf7cae25d');
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'&&digest==='29c2842a80e668f9e49abdb6c020c489da5f9c7c74723ee2228c172ea74d21a5')
  return rpcDigestMatches(expected,'9e261b5aa557dd2312bca17c1e6d2250d06fbbc1cb17fc2bab1b7e8798ef819d');
 if(expected.signature==='timeax_api.factory_timecards(text,text,text,jsonb)'&&digest==='9e261b5aa557dd2312bca17c1e6d2250d06fbbc1cb17fc2bab1b7e8798ef819d')
  return rpcDigestMatches(expected,'ec6df98a1797d0c780874f64e9efdde5500850a998e56e699e839d2b8ea572b5');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='6e858fa2a35e8b11e7d3d8e9cff64f5998ba504d5c814ee95b564fd429b01135')
  return rpcDigestMatches(expected,'36b2d33d39cd4166640b11d32e5d0d4fe13780dc64d78b7f40b5fcae987c37e2');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='36b2d33d39cd4166640b11d32e5d0d4fe13780dc64d78b7f40b5fcae987c37e2')
  return rpcDigestMatches(expected,'e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='43083628cb61dd1f6bb943c16912a102fbd7ca2941f35e9493ef071293a3e520')
  return rpcDigestMatches(expected,'e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197');
 if(expected.signature===TEAM_FUNCTION.signature&&digest==='e90893957ffd000e70f95c78c516c3d9ebb8b40a18626c1fdf2195c32d7a2197')
  return rpcDigestMatches(expected,'8e667701f81efd4d52a42b7a8dee2b11824cf82783303342ee1eba70333d21f4');
 const transition=transitions[expected.signature];
 if(expected.signature===ACCOUNT_ADMIN_SIGNATURE
    &&['cf35ca8dbd41a359faf6a21e6213561f2db5034da95fdc6a549858c1fcaf687d','a7e7dbc7082807254586c8d2d12d1db31a685b00fd769e3c127be937ec18e203'].includes(expected.sha256)
    &&digest==='a8c1d03771645b0bfe6ea13d0b67360aa614011aaab63f17d2e0610582eb9d81')return true;
 return transition!==undefined&&expected.sha256===transition[0]&&digest===transition[1];
}
// Per-process pool ceilings by lane role; see the budget note at the pool
// construction below. Unknown/future lanes default to 1: connection reuse
// without new concurrency until their role cap is reviewed.
const POOL_SIZES=new Map([
 [SESSION_ROLE,4],[PERSISTENT_SESSION_ROLE,4],[WORKSPACE_ROLE,4],['timeax_team_login',4],
 [INBOX_ROLE,2],['timeax_member_names_login',2],['timeax_timecards_login',2],
 ['timeax_factory_timecards_login',2],[WORKER_TERMS_ROLE,2],['timeax_web_push_login',2],
 ['timeax_payroll_login',2],['timeax_factory_registration_login',2],['timeax_account_login',2],
 ['timeax_agency_profile_login',2],['timeax_worker_enrollment_login',2],
 ['timeax_pay_notice_login',2],['timeax_pay_estimate_login',2],
]);
export const scopedPoolSize=role=>POOL_SIZES.get(role)??1;
export function createScopedPgLane({host,role,password,ca,namespace,functions,statements,sharedNfcSha,Client=pg.Client,Pool=pg.Pool}){
 if(!HOST.test(host)||!/^timeax_[a-z0-9_]+_login$/.test(role)||typeof password!=='string'||password.length<24
  ||password.length>256||/[\u0000-\u001f]/.test(password)||!['timeax_enrollment_rpc','timeax_api'].includes(namespace)
  ||!Array.isArray(functions)||!functions.length||!Array.isArray(statements)||!statements.length)throw Error('DB lane configuration denied');
 if(role===ISSUED_ARCHIVE_ROLE&&(functions.length!==1||functions[0]?.sha256!==ISSUED_ARCHIVE_SHA))throw Error('Issued archive requires exact fingerprint');
 if((NFC_RPC_LANES.has(role)||role===LEADER_ACCESS_ROLE||role===FACTORY_PROFILE_ROLE)&&functions.length!==1)throw Error('NFC DB lane requires exactly one reviewed RPC');
 if(role===BILLING_PROFILE_ROLE&&(functions.length!==1||statements.length!==1||statements[0]!==BILLING_PROFILE_SQL))throw Error('Billing profile lane requires exactly one statement');
 if(role===ENTERPRISE_ROLE&&(functions.length!==1||statements.length!==1||statements[0]!==ENTERPRISE_SQL))throw Error('Enterprise quote lane requires exactly one statement');
 const cert=new X509Certificate(ca);
 if(!cert.ca||Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now())throw Error('DB CA invalid');
 for(const f of functions)if(typeof f.signature!=='string'||!f.signature.startsWith(namespace+'.')
  ||!/^[0-9a-f]{64}$/.test(f.sha256)||!isApprovedRpcOwner(f.signature,f.owner,role))throw Error('Approved RPC fingerprint missing');
 const signatures=functions.map(f=>f.signature),allowed=new Set(statements);
 const bridge=role===SHARED_NFC_ROLE&&namespace==='timeax_api'&&/^[a-f0-9]{64}$/.test(sharedNfcSha??'')
  ?{signature:SHARED_NFC_SIGNATURE,owner:SHARED_NFC_OWNER,sha256:sharedNfcSha}:null;
 const checkedSignatures=bridge?[...signatures,bridge.signature]:signatures;
 const options=(markVerified)=>({host,port:5432,user:role+'.rohgpgogsdtiltbocdao',password,database:'postgres',
   application_name:'timeax-registration-scoped',connectionTimeoutMillis:7000,query_timeout:5000,
   sslnegotiation:'postgres',keepAlive:true,
   ssl:{ca:cert.toString(),rejectUnauthorized:true,minVersion:'TLSv1.2',servername:host,
    checkServerIdentity(name,peer){
     if(name!==host)return Error('TLS identity denied');
     const error=checkServerIdentity(host,peer);if(!error)markVerified();return error;
    }}});
 async function guardedOperation(client,operation,needsBridge){
   const gate=await client.query(PREFLIGHT_SQL,[role,namespace,checkedSignatures]);
   if(gate.rows?.length!==1||gate.rows[0]?.ok!==true)throw Error('DB role preflight denied');
   const rows=gate.rows[0].functions;
   if(!Array.isArray(rows)||rows.length<functions.length||rows.length>checkedSignatures.length)throw Error('RPC definition missing');
   const bridgeRow=bridge&&rows.find(row=>row.signature===bridge.signature);
   if(needsBridge&&!bridgeRow?.allowed)throw Error('NFC bridge unavailable');
   const expectedFunctions=bridgeRow?.allowed?[...functions,bridge]:functions;
   for(const expected of expectedFunctions){
    const row=rows.find(x=>x.signature===expected.signature);
    if(!row||row.owner!==expected.owner||row.prosecdef!==true||row.allowed!==true||row.grantable!==false
     ||JSON.stringify(row.proconfig)!==JSON.stringify(['search_path=pg_catalog, pg_temp'])
     ||!rpcFingerprintMatches(expected,row.definition_sha256))throw Error('RPC fingerprint preflight denied');
   }
   return operation(client);
 }
 // Reuse verified connections, never identity results or ACLs: every lane
 // is pooled now, so a query no longer pays a fresh TLS+auth handshake, and
 // the pool ceiling also bounds how many connections one lane can hold.
 // Sizes are per process. Entry-path lanes that every cabinet request waits
 // on (session, workspace gate, team) get 4 so one slow query cannot
 // serialize the whole cabinet; interactive/polling lanes get 2; rare or
 // deliberately single-connection lanes (billing/enterprise/branch-signup
 // role caps are 1) stay at 1. Worst case across all ~35 lanes is roughly
 // 60 connections if every pool saturated at once; pools only grow under
 // concurrent demand and idle connections are released after 15-30s, so
 // steady state is far lower. Do not raise these without checking the
 // Supabase compute connection budget (pooler session mode holds one
 // server connection per connected client). Idle pooled connections are
 // released after 3s for the same reason: with ~35 lanes, holding every
 // lane's preflight connection for 15-30s exhausted the pooler during
 // assembly and later lanes (profile, payroll) timed out and were
 // dropped for the life of the process.
 // Role CONNECTION LIMITs must leave room for an overlapping deploy (old
 // plus new process): see server/operator/pool-connection-limits.sql,
 // which raises workspace/team to 10 and the pool-2 entry lanes to 6.
 // Apply it before deploying larger pools; until then the database cap
 // still wins and excess concurrency fails closed with 53300 instead of
 // queueing in the pool.
 const verified=new WeakSet();
 class ScopedSessionClient extends Client{
  constructor(){let instance;super(options(()=>verified.add(instance)));instance=this;}
 }
 const interactiveLane=['timeax_member_names_login','timeax_timecards_login','timeax_factory_timecards_login',WORKER_TERMS_ROLE].includes(role);
 const maxPool=scopedPoolSize(role);
 const pool=maxPool?new Pool({...options(()=>{}),Client:ScopedSessionClient,max:maxPool,idleTimeoutMillis:3000,maxLifetimeSeconds:60,allowExitOnIdle:true}):null;
 pool?.on('error',()=>{});
 let lastSlowLog=-Infinity;
 async function connectAndRun(operation,needsBridge=false,discard=false){
  const start=performance.now();
  let acquired=start,completed=false,stage='connect';
  try{
   if(pool){
    const client=await pool.connect();acquired=performance.now();stage='verify-and-run';
    let failure;
    try{
     if(!verified.has(client))throw Error('DB TLS identity not verified');
     const value=await guardedOperation(client,operation,needsBridge);completed=true;return value;
    }catch(error){failure=error;throw error;}finally{client.release(failure??(discard?true:undefined));}
   }
   let tlsVerified=false;
   const client=new Client(options(()=>{tlsVerified=true}));
   client.on('error',()=>{});
   try{
    await client.connect();if(!tlsVerified)throw Error('DB TLS identity not verified');
    acquired=performance.now();stage='verify-and-run';
    const value=await guardedOperation(client,operation,needsBridge);completed=true;return value;
   }finally{await client.end().catch(()=>{})}
  }finally{
   const end=performance.now();
   if(end-start>=900&&(!completed||end-lastSlowLog>=15000)){
    lastSlowLog=end;
    // Lane names are fixed by configuration; never log arguments, SQL, users or errors.
    console.warn('[timeax-db-latency]',JSON.stringify({lane:role,stage,completed,ms:Math.round(end-start),connectMs:Math.round((stage==='connect'?end:acquired)-start)}));
   }
  }
 }
 return Object.freeze({
  preflight:({discard=false}={})=>connectAndRun(async()=>true,false,discard===true),
  query(sql,args){if(!allowed.has(sql))return Promise.reject(Error('SQL statement denied'));return connectAndRun(client=>client.query(sql,args))},
  ...(bridge?{sharedNfc:Object.freeze({
   preflight:()=>connectAndRun(async()=>true,true),
   query(sql,args){if(sql!==SHARED_NFC_SQL)return Promise.reject(Error('NFC statement denied'));return connectAndRun(client=>client.query(sql,args),true)},
  })}:{}),
 });
}
