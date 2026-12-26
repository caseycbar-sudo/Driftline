/** Evidence register, not a general ledger or an accounting/tax determination. All amounts are integer USD cents. */
export type LedgerKind = "cash_receipt" | "service_delivered" | "groceries_receipt" | "chef_pay_candidate" | "time_record" | "proposal" | "payment_review" | "visit_review";
export type LedgerRow = {
  sourceId: string; kind: LedgerKind; date: string; evidenceTimestamp: string; eventId: number | null;
  status: string; amountCents: number | null; serviceCents: number | null; groceryCents: number | null;
  currency: "USD" | null; environment: string; providerReference: string;
  evidence: string; mockEligible: boolean; minutes: number | null; mileageHundredths: number | null;
};
type Raw = Record<string, unknown>;
const str=(v:unknown)=>typeof v==="string"?v:"";
const integer=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0?Number(v):null;
const date=(v:unknown)=>str(v).slice(0,10);
const oregonDate=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
export function businessDate(v:unknown){
 const raw=str(v),timestamp=Date.parse(raw);
 if(!Number.isFinite(timestamp))return "";
 const parts=oregonDate.formatToParts(timestamp),part=(kind:string)=>parts.find(p=>p.type===kind)?.value||"";
 return part("year")+"-"+part("month")+"-"+part("day");
}
export function expandedUtcRange(range:{from:string;to:string}){
 const shift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
 return {from:shift(range.from,-1),to:shift(range.to,1)};
}
const id=(v:unknown)=>integer(v)||0;
const money=(v:unknown)=>integer(v);
const validDate=(v:unknown)=>/^\d{4}-\d{2}-\d{2}$/.test(str(v))&&Number.isFinite(Date.parse(str(v)))&&new Date(str(v)).toISOString().slice(0,10)===v;
export function ledgerRange(from:unknown,to:unknown){
 if(!validDate(from)||!validDate(to)||String(from)>String(to)||Date.parse(String(to))-Date.parse(String(from))>366*86400000) return null;
 return {from:String(from),to:String(to)};
}
function row(sourceId:string,kind:LedgerKind,d:string,eventId:number|null,status:string,evidence:string,amountCents:number|null=null,extra:Partial<LedgerRow>={}):LedgerRow{
 return {sourceId,kind,date:d,evidenceTimestamp:"",eventId,status,amountCents,serviceCents:null,groceryCents:null,currency:amountCents===null?null:"USD",environment:"",providerReference:"",evidence,mockEligible:false,minutes:null,mileageHundredths:null,...extra};
}
export function paymentEvidence(p:Raw):LedgerRow{
 const sourceId="payment:"+id(p.id)+":receipt", d=businessDate(p.paid_at||p.created_at)||businessDate(p.created_at), eventId=id(p.schedule_event_id)||null;
 const amount=money(p.amount_cents), service=money(p.service_cents), grocery=money(p.grocery_cents), env=str(p.environment), reference=str(p.square_payment_id);
 const extra={environment:env,providerReference:reference,evidenceTimestamp:str(p.paid_at||p.created_at)};
 if(str(p.status)!=="paid")return row(sourceId,"payment_review",d,eventId,str(p.status),"Unsettled or canceled payment record; not counted as cash received.",amount,extra);
 if(amount===null||amount<=0||!reference||!["sandbox","production"].includes(env)||!validDate(d)||!businessDate(p.paid_at)||Number(p.provider_count)!==1)
   return row(sourceId,"payment_review",d,eventId,"reconcile","Paid status without unique complete processor evidence; verify source before counting.",amount,extra);
 // A receipt records cash, not another sale. Only a proven meal-prep exact split is allocated; all other links may be deposits.
 const split=service!==null&&grocery!==null&&service+grocery===amount;
 if(!split)return row(sourceId,"payment_review",d,eventId,"reconcile","Recorded payment split does not equal total; reconcile before counting.",amount,extra);
 const exactMeal=!!eventId&&str(p.event_service_type)==="meal_prep"&&str(p.event_status)==="completed"&&p.event_identity_match===1&&service===money(p.event_price_cents)&&grocery===money(p.event_grocery_cents);
 const eligibleKind=str(p.kind)==="visit_charge"||str(p.kind)==="pay_link";
 if(!eligibleKind||str(p.kind)==="visit_charge"&&!exactMeal)return row(sourceId,"payment_review",d,eventId,"reconcile","Payment is not matched to the expected completed meal-prep visit; verify before counting.",amount,extra);
 return row(sourceId,"cash_receipt",d,eventId,"recorded_paid",exactMeal?"Processor receipt recorded; meal-prep split matches completed visit. Not a second sale.":"Processor receipt recorded; unallocated receipt/deposit, not recognized service revenue.",amount,{...extra,serviceCents:exactMeal?service:null,groceryCents:exactMeal?grocery:null,mockEligible:true});
}
export function visitEvidence(v:Raw):LedgerRow[]{
 const n=id(v.id),d=date(v.service_date),price=money(v.price_cents),grocery=money(v.grocery_cents),pay=money(v.chef_pay_cents),out:LedgerRow[]=[];
 const done=str(v.status)==="completed"&&!!str(v.completed_at)&&v.completion_identity_match===1&&str(v.chef_response)==="accepted";
 if(done&&price!==null&&price>0)out.push(row("visit:"+n+":service","service_delivered",d,n,"recorded_delivery","Completed visit and matching chef attestation; service revenue candidate, not proof of payment or accounting recognition.",price,{mockEligible:true,evidenceTimestamp:str(v.completed_at)}));
 else if(str(v.status)==="completed"||price!==null&&price>0)out.push(row("visit:"+n+":service","visit_review",d,n,str(v.status),"Booking price or incomplete completion evidence; not counted as delivered service.",price));
 if(grocery!==null&&grocery>0){
  const valid=done&&v.receipt_present===true;
  out.push(row("visit:"+n+":groceries",valid?"groceries_receipt":"visit_review",d,n,valid?"receipt_stored":"reconcile",valid?"Actual grocery amount with stored receipt; reimbursement/expense classification requires review.":"Grocery amount without matching completion and accessible receipt; not counted.",grocery,{mockEligible:valid,evidenceTimestamp:str(v.completed_at)}));
 }
 if(pay!==null&&pay>0){
  out.push(row("visit:"+n+":chef-pay",done?"chef_pay_candidate":"visit_review",d,n,done?"recorded_flat_amount":"not_due","Recorded schedule chef compensation; not actual payout, wage calculation, approval or tax classification.",pay,{mockEligible:done,evidenceTimestamp:str(v.completed_at)}));
 }
 return out;
}
export function requestEvidence(v:Raw):LedgerRow{
 return row("request:"+id(v.id)+":proposal","proposal",businessDate(v.created_at),id(v.schedule_event_id)||null,str(v.status),"Quote/request amount only; neither earned nor received.",money(v.price_cents),{evidenceTimestamp:str(v.created_at)});
}
export function timeEvidence(t:Raw):LedgerRow{
 const start=Date.parse(str(t.started_at)),end=Date.parse(str(t.ended_at)),minutes=Number.isFinite(start)&&Number.isFinite(end)&&end>=start?Math.round((end-start)/60000):null;
 return row("time:"+id(t.id),"time_record",businessDate(t.started_at),id(t.schedule_event_id)||null,minutes===null?"open_or_invalid":"recorded","Time/mileage evidence only; no rate, payment or sum of overlapping hours inferred.",null,{minutes,mileageHundredths:integer(t.mileage_hundredths),evidenceTimestamp:str(t.started_at)});
}
export function ledgerTotals(rows:LedgerRow[]){
 // Each total stands alone; service delivery and cash receipt may represent the same visit.
 const sum=(kind:LedgerKind,env?:string)=>rows.filter(r=>r.kind===kind&&(env===undefined||r.environment===env)).reduce((s,r)=>s+(r.amountCents||0),0);
 return {sandboxCashCents:sum("cash_receipt","sandbox"),productionCashCents:sum("cash_receipt","production"),serviceDeliveryCandidateCents:sum("service_delivered"),groceryReceiptCents:sum("groceries_receipt"),chefPayCandidateCents:sum("chef_pay_candidate"),reviewCount:rows.filter(r=>r.kind==="payment_review"||r.kind==="visit_review").length,proposalCount:rows.filter(r=>r.kind==="proposal").length,timeRecordCount:rows.filter(r=>r.kind==="time_record").length};
}
const columns=["sourceId","kind","date","evidenceTimestamp","eventId","status","amountCents","serviceCents","groceryCents","currency","environment","providerReference","evidence","minutes","mileageHundredths"] as const;
function csvCell(v:unknown){let s=v===null?"":String(v);if(typeof v==="string"&&/^[\s\u0000-\u001f]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function ledgerCsv(rows:LedgerRow[]){return columns.join(",")+"\r\n"+rows.map(r=>columns.map(c=>csvCell(r[c])).join(",")).join("\r\n")+"\r\n";}
export function mockPayload(r:LedgerRow){
 if(!r.mockEligible||r.environment==="production")return null;
 // Explicitly allowlisted fields; no household, address, email, card, notes, receipt URL or personal information.
 return JSON.stringify(Object.fromEntries(columns.map(c=>[c,r[c]])));
}
export function mockResult(expected:string,actual:string|null){return actual===expected?"mock_verified":"mismatch";}
