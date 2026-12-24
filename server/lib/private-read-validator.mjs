import {createHash} from 'node:crypto';

// Compute only after the actual authorized read. No shared server cache, no
// bypass of current session/membership checks, no persistence on disk.
export function privateReadResponse(request,session,value,headers){
 const body=JSON.stringify(value);
 const etag='"'+createHash('sha256').update(JSON.stringify([session.issuer,session.subject,new URL(request.url).pathname])).update('\0').update(body).digest('hex')+'"';
 const out={...headers,ETag:etag};
 return request.headers.get('if-none-match')===etag
  ?new Response(null,{status:304,headers:out})
  :new Response(body,{status:200,headers:{...out,'Content-Type':'application/json'}});
}
