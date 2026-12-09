// The setup URL and the URL returned by a real scan serve different purposes.
// Never open the former or accept a template as evidence of a tap.
const path='/nfc/stationary-clock';
const blankScan=/^#tap=([a-f0-9]{32})[.]0{32}[.]0{16}$/i;
const actualScan=/^#tap=([a-f0-9]{32})[.]([a-f0-9]{32})[.]([a-f0-9]{16})$/i;

function scopedHash(raw:string,origin:string){
 try{
  const url=new URL(raw.trim());
  return url.origin===origin&&url.pathname===path&&!url.search&&!url.username&&!url.password?url.hash:null;
 }catch{return null;}
}

export function stationaryCardWriteTemplate(setup:string,origin:string){
 const hash=scopedHash(setup,origin),match=hash&&blankScan.exec(hash);
 if(!match||/^0+$/.test(match[1]))return null;
 return origin+path+'#tap='+match[1]+'.{picc}.{cmac}';
}

export function stationaryCardTapEvidence(raw:string,setup:string,origin:string){
 if(!stationaryCardWriteTemplate(setup,origin))return null;
 const matches=actualScan.exec(scopedHash(raw,origin)??''),expected=blankScan.exec(scopedHash(setup,origin)??'');
 if(!matches||!expected||matches[1].toLowerCase()!==expected[1].toLowerCase()||/^0+$/.test(matches[2]+matches[3]))return null;
 return matches[0].slice('#tap='.length);
}
