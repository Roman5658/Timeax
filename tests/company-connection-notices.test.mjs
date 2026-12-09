import test from 'node:test';
import assert from 'node:assert/strict';
import {bellTarget,isActionNotice,noticeDestination,latestBellPreviews} from '../src/hosted/notification-navigation.ts';
import {companyConnectionAnchor,incomingCompanyConnectionNotices} from '../src/hosted/company-connection-notice-domain.ts';

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const createdAt='2026-12-09T12:00:00Z';
test('only pending incoming items with usable IDs and dates become directory request notifications',()=>{
 const incoming={id:id(1),incoming:true,name:'Factory',siteName:'Site A',createdAt};
 assert.deepEqual(incomingCompanyConnectionNotices({offers:[incoming,{...incoming,id:id(2),incoming:false},
  {...incoming,id:id(3),createdAt:'not-a-date'},incoming,{...incoming,id:'bad'}]}),[{id:id(1),name:'Factory',siteName:'Site A',createdAt}]);
 assert.deepEqual(incomingCompanyConnectionNotices(undefined),[]);
});
test('existing bell sends exact incoming connection hash to setup and keeps other notification destinations',()=>{
 const anchor=companyConnectionAnchor(id(1));
 assert.equal(bellTarget('#'+anchor),anchor);
 assert.equal(bellTarget('#company-connection-unknown'),undefined);
 assert.equal(noticeDestination(anchor),'setup');
 assert.equal(noticeDestination('agency-application-'+id(2)),'workers?tab=applications');
 assert.equal(noticeDestination('team-message-'+id(3)),'messages');
 assert.equal(isActionNotice(anchor),true);
 assert.equal(latestBellPreviews([{anchor,title:'Factory request',summary:'Factory',at:createdAt,unread:true}]).length,1);
});
