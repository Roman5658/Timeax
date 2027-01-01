import {isScopedFactoryReceiptRead} from './factory-receipt-history.server.mjs';

// The hosted gateway rejects every query string by default. These are the
// exact scoped GET reads whose handlers define a query shape; anything else
// (extra, repeated or malformed parameters) stays rejected at the gateway.
// The route handler still validates the session, exact role and membership.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const month=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const publicationCursor=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z~[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function isScopedReadQuery(method,url){
 if(isScopedFactoryReceiptRead(method,url))return true;
 if(method!=='GET'||!url.search||url.search.length>384||url.searchParams.size!==1)return false;
 const match=url.pathname.match(/^\/api\/(team|timecards|payslips|factory-timecards)\/([0-9a-f-]+)\/(home|context-live|context)$/);
 if(!match||!uuid(match[2]))return false;
 const [,lane,,action]=match;
 if(lane==='team'&&action==='home'||lane==='timecards'&&action==='context-live')
  return month(url.searchParams.get('month'));
 if(lane==='factory-timecards'&&action==='context')
  return month(url.searchParams.get('workerMonth'))||month(url.searchParams.get('month'));
 if(lane==='payslips'&&action==='context')
  return publicationCursor.test(url.searchParams.get('workerPublicationPage')??'');
 return false;
}
