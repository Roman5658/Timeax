// Match only single-purpose routes whose actual panels already require these
// capabilities. Mixed routes (settings, hours and notifications) have their
// own entry points and must not disappear as an entire section.
export function isAgencySectionOffered(section:string,has:(capability:string)=>boolean):boolean{
 switch(section){
  case 'messages':
  case 'schedule':
   return has('team');
  case 'accountants':
   return has('team')&&has('payroll');
  case 'payslips':
   return has('payroll');
  default:
   return true;
 }
}
