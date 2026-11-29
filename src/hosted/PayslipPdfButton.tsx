import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {PayPublication} from './payslips';
import {downloadPayslipPdf,makePayslipPdf,payslipPdfFileName,payslipPdfLines} from './payslip-pdf';

/** Accepts only publications already verified by the cabinet/personal-account boundary. */
export function PayslipPdfButton({publication,disabled}:{publication:PayPublication;disabled?:boolean}){
 const {t,i18n}=useTranslation(),[failed,setFailed]=useState(false),[sharing,Sharing]=useState(false);
 const tx=(key:string,values?:Record<string,unknown>)=>t('canonicalPayslips.'+key,values??{});
 return <><button type="button" className="button button--outline" disabled={disabled||sharing} onClick={()=>{
  try{
   setFailed(false);
   const lines=payslipPdfLines(publication,tx,t('memberNames.historicalMissing'),t('memberNames.reference'),i18n.resolvedLanguage??'pl');
   // Synchronous construction preserves the user gesture on mobile Safari.
   const pdf=makePayslipPdf(tx('document'),lines);
   const mobile=window.matchMedia('(pointer: coarse)').matches||/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
   const file=new File([pdf],payslipPdfFileName(publication),{type:'application/pdf'}),data={files:[file]};
   if(mobile&&navigator.share&&navigator.canShare?.(data)){
    Sharing(true);
    void navigator.share(data).catch(error=>{if(error?.name!=='AbortError')setFailed(true)}).finally(()=>Sharing(false));
   }else downloadPayslipPdf(pdf,publication,mobile);
  }catch{setFailed(true)}
 }}>{tx('downloadPdf')}</button>{failed&&<p role="alert">{tx('pdfFailed')}</p>}</>;
}
