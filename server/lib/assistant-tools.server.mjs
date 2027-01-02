// Tool registry for the Timeax assistant.
//
// The model is the understanding layer: it reads the capability map,
// who is asking (role/cabinet/language/screen/month), the safe dialogue
// context (what it did last, without names/sums) and the message with
// slips, then picks one tool or a short plan of 2-3 tools from this
// registry — or offers 2-3 clarify buttons when it truly doubts. Code
// validates
// the choice: the tool must exist, parameters must be well-formed, and
// the tool must be allowed for this role/cabinet. Execution always goes
// through the same internal handlers as the UI buttons, so rights are
// identical to the interface; money is calculated by code and important
// sends/issue happen only after explicit human confirmation.
//
// Privacy: the router prompt carries the map, context and the user's
// own words (their message and earlier user messages only, never the
// assistant's earlier exact answers) — no worker names or organisation
// data from Timeax records. Exact/deterministic answers (hours, money,
// names, absence reasons) never reach the model for rephrasing; when
// the model phrases a general answer, factsForModel() first reduces
// the tool facts to aggregated counters without names, exact amounts,
// rates, deductions or absence reasons.

export const ASSISTANT_TOOLS=[
 {id:'hours_read',intent:'hours',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Recorded hours and shifts for a month, a named person (params.person, staff only), a named worksite/production (params.site) or one day (params.date) in the current cabinet. Own hours for a worker, team data for staff.'},
 {id:'salary_calc',intent:'salary',roles:['worker'],
  about:'Own pay for a month: preliminary amount from the cabinet rate, or calculation from a stated rate and netto/brutto.'},
 {id:'payslips',intent:'payslips',roles:['worker','agency_admin'],
  about:'Worker: own issued payslip sum for a month (factory worker: own factory payslip from the direct-staff source, not the agency section). Agency: check readiness, prepare drafts, issue only after confirmation.'},
 {id:'schedule_read',intent:'schedule',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Planned shifts (schedule): who should come on a day (params.date, e.g. tomorrow), optionally a named person (params.person) or worksite (params.site). Plan, not recorded fact.'},
 {id:'people_scan',intent:'people-scan',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Scan every worker of this cabinet (staff; a worker only themselves): params.scan=absences counts a named person missed planned days in a month with dates, ranking finds who has most missed days, missed lists who was scheduled today and has not clocked in/recorded hours, present lists who actually worked on a day, absent lists reported absences, no-show lists planned people with no recorded shift. params.person, params.date, params.month as stated.'},
 {id:'messages_read',intent:'messages',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'How many workspace messages need attention; opens the messages section.'},
 {id:'notifications_read',intent:'notifications',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'The bell counter and what needs attention, from the same sources as the header bell: team messages/notices, absences, join requests, backdated shifts, receipts, payslip notices, applications, missing/offline NFC marks, company connections and placements, factory review/confirmation notices.'},
 {id:'workers_read',intent:'workers',roles:['agency_admin','factory_admin','team_leader'],
  about:'How many workers are in this cabinet (real roster: own staff and agency workers where the cabinet has both) and how many have shifts this month; counts only.'},
 {id:'productions_read',intent:'productions',roles:['agency_admin','factory_admin'],
  about:'Worksites/productions of this cabinet and linked agencies/factories.'},
 {id:'settings_read',intent:'settings',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Cabinet settings state (payslips on/off and auto-draft, accountants count, worksites and planning, absence comments, own rate set or not, language) and where to change them.'},
 {id:'absence_report',intent:'absence',roles:['worker'],
  about:'Report own absence for a date or a range (params.date..params.dateTo, e.g. sick for three days) with a reason (params.reason); sends after confirmation to agency/foreman.'},
 {id:'absence_cancel',intent:'absence-cancel',roles:['worker'],
  about:'Cancel own reported absence and notify the original recipients, after confirmation.'},
 {id:'message_send',intent:'message',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Draft a workspace message (agency/foreman/workers) and send it after confirmation.'},
 {id:'missed_clock',intent:'missed-clock',roles:['worker'],
  about:'Fix a missed clock-in/out (dead phone, forgotten scan): record or correct hours, or draft a message where manual entry is not allowed (NFC/attendance site).'},
 {id:'shift_record',intent:'shift-record',roles:['worker'],
  about:'Ordinary own shift entry or correction stated by the worker (params.date, params.startTime, params.endTime, e.g. record today 6-14, fix yesterday to 7-15), through the same handlers as the UI, after confirmation; on NFC/manual-off sites explain the mode and offer a message to the leader instead.'},
 {id:'delete_shift',intent:'delete-shift',roles:['worker'],
  about:'Delete own shift where rights allow, always notifying the agency; otherwise send a deletion request.'},
 {id:'template_create',intent:'template-create',roles:['worker'],
  about:'Create own shift template / quick-record button (name, startTime, endTime) after confirmation; the site recording mode (self-record vs NFC) is checked first.'},
 {id:'templates_help',intent:'templates-help',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Explain shift templates and arranging/moving the quick-record buttons on the worker screen, taking the site mode into account: self-record sites use the button, NFC sites record by card and the template does not record a shift by itself.'},
 {id:'personal_rate_help',intent:'personal-rate',roles:['worker'],
  about:'Explain and open the worker own hourly rate (menu «Calculate pay»): net or gross per hour, saved on the device, after which the preliminary earnings amount shows in the workspace; state the current rate when set.'},
 {id:'loading_help',intent:'loading',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Explain loading problems from tab diagnostics, distinguishing server waking/503, access denied/403, expired session/401, offline, empty state and stale cache; offer a soft section refresh and a developer report.'},
 {id:'cabinet_help',intent:'cabinet',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Why the cabinet did not open / access state.'},
 {id:'navigate',intent:'navigate',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Open a named section of the current cabinet (params.section).'},
 {id:'language_change',intent:'language',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Change the interface language (params.language: pl|uk|ru|en) or offer the language buttons. The language switcher lives in the cabinet header.'},
 {id:'explain_app',intent:'help',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Explain what Timeax and the assistant can do for this person, from the capability map.'},
 {id:'tour',intent:'tour',roles:['worker','agency_admin','factory_admin','team_leader'],
  about:'Start the guided tour of the visible menu for this role.'},
];
const BY_ID=new Map(ASSISTANT_TOOLS.map(tool=>[tool.id,tool]));
export const toolById=id=>BY_ID.get(id)??null;
export function toolsForRole(role){
 return ASSISTANT_TOOLS.filter(tool=>!role||tool.roles.includes(role));
}
export function toolCatalogue(role){
 return toolsForRole(role).map(tool=>'- '+tool.id+': '+tool.about).join('\n');
}

const MONTH=/^20\d{2}-(0[1-9]|1[0-2])$/;
const DAY=/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME=/^([01]\d|2[0-3]):[0-5]\d$/;
// Person/site/reason are free text the user stated; code only checks they
// are safe bounded strings, then matches them against real cabinet data.
// A name that matches nobody is reported honestly, never invented.
const safeText=(value,max)=>typeof value==='string'
 ?value.replace(/[<>{}[\]\\/\u0000-\u001f\u007f]/g,'').replace(/\s+/g,' ').trim().slice(0,max):'';
const realDay=value=>DAY.test(value??'')
 &&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
const SECTIONS=new Set(['home','setup','workers','timecards','factory-timecards','schedule','messages','notifications','payslips','accountants','subscription','settings','teams','own-workers','timesheets','absence','templates']);

// Validate model tool parameters. Person/site/reason are free text the
// user stated; code only checks they are safe bounded strings, then
// matches them against real cabinet data. A name that matches nobody is
// reported honestly, never invented.
function validateParams(input){
 const params={};
 if(typeof input.month==='string'&&MONTH.test(input.month))params.month=input.month;
 if(realDay(input.date))params.date=input.date;
 if(realDay(input.dateTo)&&(!params.date||input.dateTo>=params.date))params.dateTo=input.dateTo;
 const person=safeText(input.person,80);
 if(person.length>=2&&/[\p{L}]/u.test(person))params.person=person;
 const site=safeText(input.site,80);
 if(site.length>=2&&/[\p{L}\p{N}]/u.test(site))params.site=site;
 const reason=safeText(input.reason,200);
 if(reason.length>=2)params.reason=reason;
 if(typeof input.section==='string'&&SECTIONS.has(input.section))params.section=input.section;
 if(typeof input.startTime==='string'&&TIME.test(input.startTime))params.startTime=input.startTime;
 if(typeof input.endTime==='string'&&TIME.test(input.endTime))params.endTime=input.endTime;
 if(['net','gross'].includes(input.basis))params.basis=input.basis;
 if(['pl','uk','ru','en'].includes(input.language))params.language=input.language;
 if(['absences','ranking','missed','present','absent','no-show'].includes(input.scan))params.scan=input.scan;
 if(Number.isSafeInteger(input.rateCents)&&input.rateCents>=1&&input.rateCents<=1000000)
  params.rateCents=input.rateCents;
 if(typeof input.topic==='string'&&input.topic.trim())
  params.topic=input.topic.replace(/[<>{}[\]\\]/g,'').replace(/\s+/g,' ').trim().slice(0,200);
 return params;
}
const paramsOf=value=>validateParams(
 value&&typeof value==='object'&&!Array.isArray(value)?value:{});
// One validated step: {tool,params}, {denied} for a foreign role, or
// {invalid:reason} when unusable.
function validateStep(step,role){
 if(!step||typeof step!=='object'||Array.isArray(step))return {invalid:'not-object'};
 const tool=BY_ID.get(step.tool);
 if(!tool)return {invalid:'unknown-tool'};
 if(role&&!tool.roles.includes(role))return {denied:tool.id};
 return {tool,params:paramsOf(step.params)};
}
// Clarify-button options round-trip through the browser as a confirm
// payload, so they carry only non-personal parameters: no person/site
// names, no absence reason, no rate/basis, no message topic. A forged
// payload can therefore only re-run a role-checked read/navigation the
// user could ask for in words anyway.
const OPTION_PARAM_KEYS=['month','date','dateTo','section','scan','language','startTime','endTime'];
function validateOptions(raw,role){
 if(!Array.isArray(raw))return [];
 const options=[];
 for(const item of raw.slice(0,3)){
  const step=validateStep(item,role);
  if(!step.tool)continue;
  const label=safeText(item.label,80);
  if(label.length<2)continue;
  const params={};
  for(const key of OPTION_PARAM_KEYS)if(step.params[key]!==undefined)params[key]=step.params[key];
  if(options.some(o=>o.tool.id===step.tool.id
   &&JSON.stringify(o.params)===JSON.stringify(params)))continue;
  options.push({label,tool:step.tool,params});
 }
 return options.length>=2?options:[];
}

// Validate a model tool choice. Returns {tool,params} for one tool,
// {plan:[{tool,params}]} for a compound request (2-3 steps, executed
// in order by code, stopping before anything that needs confirmation),
// {clarify,options} for a clarifying question with 2-3 interpretation
// buttons, {special:'support-contact'|'unsupported'} when the model
// agrees the request is for the developer or beyond the assistant,
// {denied} for a foreign role, or {invalid:reason} when the choice is
// unusable (caller falls back to deterministic routing and logs the
// reason, without personal data). Numbers the model invents are dropped
// unless the user stated them: rate/basis params are accepted only when
// the user text supports them, checked by the caller through
// parseRate/parseBasis.
export function validateModelChoice(raw,{role}={}){
 let parsed=raw;
 if(typeof raw==='string'){
  try{parsed=JSON.parse(raw.replace(/^```(?:json)?|```$/gm,'').trim())}catch{return {invalid:'bad-json'}}
 }
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return {invalid:'not-object'};
 if(typeof parsed.clarify==='string'&&parsed.clarify.trim()){
  const text=parsed.clarify.replace(/\s+/g,' ').trim().slice(0,300);
  return text?{clarify:text,options:validateOptions(parsed.options,role)}
   :{invalid:'empty-clarify'};
 }
 if(parsed.tool==='support_contact'||parsed.tool==='support-contact')
  return {special:'support-contact'};
 if(parsed.tool==='unsupported')return {special:'unsupported'};
 if(Array.isArray(parsed.plan)){
  if(!parsed.plan.length||parsed.plan.length>3)return {invalid:'bad-plan'};
  const plan=[];
  for(const item of parsed.plan){
   if(item?.tool==='support_contact'||item?.tool==='support-contact'
    ||item?.tool==='unsupported')return {invalid:'special-in-plan'};
   const step=validateStep(item,role);
   if(step.invalid)return step;
   if(step.denied)return step;
   if(plan.some(s=>s.tool.id===step.tool.id
    &&JSON.stringify(s.params)===JSON.stringify(step.params)))continue;
   plan.push(step);
  }
  if(!plan.length)return {invalid:'bad-plan'};
  return plan.length===1?plan[0]:{plan};
 }
 return validateStep(parsed,role);
}
