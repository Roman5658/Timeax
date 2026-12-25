import {useEffect,useState} from 'react';
import {readPersonalHourlyRate,type PersonalHourlyRate} from './personal-hourly-rate.ts';
function load(key:string|undefined){
 try{return key?readPersonalHourlyRate(localStorage.getItem(key)):undefined}catch{return undefined}
}
// Rate and display preference remain local and are fenced by exact membership.
export function usePersonalHourlyRate(key:string|undefined){
 const [saved,setSaved]=useState(()=>({key,rate:load(key)}));
 useEffect(()=>{
  setSaved({key,rate:load(key)});
  function changed(e:StorageEvent){if(e.key===key||e.key===null)setSaved({key,rate:load(key)})}
  window.addEventListener('storage',changed);
  return()=>window.removeEventListener('storage',changed);
 },[key]);
 function save(rate:PersonalHourlyRate){
  if(!key)return false;
  try{localStorage.setItem(key,JSON.stringify(rate));setSaved({key,rate});return true}catch{return false}
 }
 return {rate:saved.key===key?saved.rate:undefined,save};
}
