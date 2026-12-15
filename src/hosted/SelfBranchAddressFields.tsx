import {useTranslation} from 'react-i18next';

export type BranchAddress={city:string;postalCode:string;streetAddress:string};
export const emptyBranchAddress:BranchAddress={city:'',postalCode:'',streetAddress:''};
export function SelfBranchAddressFields({value,onChange,disabled}:{value:BranchAddress;onChange:(value:BranchAddress)=>void;disabled:boolean}){
 const {t}=useTranslation();
 return <fieldset className="auth-form" disabled={disabled}>
  <legend>{t('selfService.locationAddressTitle')}</legend>
  <p>{t('selfService.locationAddressHelp')}</p>
  <label className="field-label">{t('selfService.locationCity')}<input autoComplete="address-level2" value={value.city} onChange={e=>onChange({...value,city:e.target.value})} required minLength={2} maxLength={100}/></label>
  <label className="field-label">{t('selfService.locationPostalCode')}<input autoComplete="postal-code" inputMode="text" pattern={'[0-9]{2}-?[0-9]{3}'} placeholder="00-000" value={value.postalCode} onChange={e=>onChange({...value,postalCode:e.target.value})} required maxLength={6}/></label>
  <label className="field-label">{t('selfService.locationStreet')}<input autoComplete="address-line1" value={value.streetAddress} onChange={e=>onChange({...value,streetAddress:e.target.value})} required minLength={2} maxLength={180}/></label>
 </fieldset>;
}
