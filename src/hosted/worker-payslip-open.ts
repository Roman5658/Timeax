import type {PayContext,PayPublication} from './payslips';

// This is the issued document already delivered and validated by the private context read.
// Do not share or persist it beyond the worker's currently mounted workspace.
export function loadedWorkerPayslip(context:PayContext|undefined,org:string,id:string):PayPublication|undefined{
 if(context?.role!=='worker'||context.organizationId!==org)return;
 return context.published.find(p=>p.id===id&&p.document.source.agencyId===org&&p.document.source.workerKey===context.membershipId);
}
