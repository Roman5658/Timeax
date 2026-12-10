type BadgeSupport={
 setAppBadge?:(contents?:number)=>Promise<void>;
 clearAppBadge?:()=>Promise<void>;
};

export function foregroundBadgeCount(count:number,dataReady:boolean,reason:string){
 if(reason==='login'||reason==='denied')return 0;
 return dataReady&&Number.isSafeInteger(count)&&count>=0?count:undefined;
}

let updates=Promise.resolve();
// The OS may suppress badges even when the API call succeeds. Never change app
// notification state based on its return value, and don't store a guessed total.
export function updateTimeaxAppBadge(nav:BadgeSupport,count:number):Promise<boolean>{
 if(!Number.isSafeInteger(count)||count<0||
  !(typeof nav.setAppBadge==='function'||count===0&&typeof nav.clearAppBadge==='function'))return Promise.resolve(false);
 const update=updates.then(async()=>{
  try{
   if(count===0&&typeof nav.clearAppBadge==='function')await nav.clearAppBadge();
   else if(typeof nav.setAppBadge==='function')await nav.setAppBadge(count);
   else return false;
   return true;
  }catch{return false}
 });
 // Keep fast read/archive changes ordered; an old set must not win over zero.
 updates=update.then(()=>undefined);
 return update;
}
