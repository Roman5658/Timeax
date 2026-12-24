// One snapshot per mounted reader, held only in memory. An ETag is only a
// transfer optimization: the server must authorize and re-read on every poll.
type Snapshot={scope:string;tag:string;value:unknown};
export function createPrivateReadValidator(){
 let snapshot:Snapshot|undefined,sequence=0;
 return {
  async read<T>(scope:string,send:(tag?:string)=>Promise<Response>,parse:(response:Response)=>Promise<T>,signal?:AbortSignal):Promise<T>{
   if(snapshot?.scope!==scope)snapshot=undefined;
   const previous=snapshot,serial=++sequence;
   const response=await send(previous?.tag);
   signal?.throwIfAborted();
   if(response.status===401||response.status===403){if(serial===sequence)snapshot=undefined;}
   if(response.status===304){
    if(!previous||response.headers.get('etag')!==previous.tag)throw Error('unavailable');
    return previous.value as T;
   }
   const value=await parse(response);signal?.throwIfAborted();
   const tag=response.headers.get('etag');
   if(serial===sequence)snapshot=response.status===200&&tag&&/^"[0-9a-f]{64}"$/.test(tag)?{scope,tag,value}:undefined;
   return value;
  },
  clear(){snapshot=undefined;sequence++}
 };
}
