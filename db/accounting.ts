import { env } from "cloudflare:workers";
import {ACCOUNTING_LOCAL_MOCK_OPEN} from "../app/release-gates";
import { expandedUtcRange, ledgerTotals, mockPayload, mockResult, paymentEvidence, requestEvidence, timeEvidence, visitEvidence, type LedgerRow } from "../app/accounting-core";
import { sha256Hex } from "../app/auth-core";

type Raw = Record<string, unknown>;
export type LedgerRange={from:string;to:string};
const MAX=1000;
function database(){if(!env.DB)throw new Error("Accounting evidence database unavailable");return env.DB;}
/** Explicit local-only opt-in. No provider clients are imported or called. */
export function localAccountingMockEnabled(requestUrl:string){
 if(!ACCOUNTING_LOCAL_MOCK_OPEN)return false;
 const e=env as unknown as {ACCOUNTING_LOCAL_MOCK?:string;SQUARE_ENVIRONMENT?:string};
 try{
  const url=new URL(requestUrl);
  return e.ACCOUNTING_LOCAL_MOCK==="1"&&e.SQUARE_ENVIRONMENT==="sandbox"&&url.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(url.hostname);
 }catch{return false;}
}
export async function readAccountingLedger(range:LedgerRange){
 const db=database(),a=range.from,b=range.to,utc=expandedUtcRange(range);
 // Date-limited evidence register. Never silently truncate an export.
 const statements=[
  db.prepare(`SELECT p.id,p.schedule_event_id,p.kind,p.status,p.amount_cents,p.service_cents,p.grocery_cents,p.environment,p.square_payment_id,p.paid_at,p.created_at,
    s.status AS event_status,s.service_type AS event_service_type,s.price_cents AS event_price_cents,s.grocery_cents AS event_grocery_cents,
    CASE WHEN lower(p.customer_email)=lower(s.customer_email) AND p.customer_email<>'' THEN 1 ELSE 0 END AS event_identity_match,
    (SELECT count(*) FROM payments p2 WHERE p2.environment=p.environment AND p2.square_payment_id=p.square_payment_id AND p2.square_payment_id<>'') AS provider_count
    FROM payments p LEFT JOIN schedule_events s ON s.id=p.schedule_event_id
    WHERE substr(CASE WHEN p.paid_at<>'' THEN p.paid_at ELSE p.created_at END,1,10) BETWEEN ? AND ? ORDER BY p.id LIMIT ?`).bind(utc.from,utc.to,MAX+1),
  db.prepare(`SELECT s.id,s.service_date,s.status,s.price_cents,s.grocery_cents,s.chef_pay_cents,s.chef_response,s.receipt_key,c.completed_at,
    CASE WHEN lower(s.customer_email)=lower(c.customer_email) AND lower(s.chef_email)=lower(c.chef_email) AND s.chef_email<>'' AND s.customer_email<>'' THEN 1 ELSE 0 END AS completion_identity_match
    FROM schedule_events s LEFT JOIN visit_completions c ON c.schedule_event_id=s.id WHERE s.service_date BETWEEN ? AND ? ORDER BY s.id LIMIT ?`).bind(a,b,MAX+1),
  db.prepare("SELECT id, status, price_cents, created_at, schedule_event_id FROM session_requests WHERE substr(created_at,1,10) BETWEEN ? AND ? ORDER BY id LIMIT ?").bind(utc.from,utc.to,MAX+1),
  db.prepare("SELECT id,schedule_event_id,started_at,ended_at,mileage_hundredths FROM chef_time_entries WHERE substr(started_at,1,10) BETWEEN ? AND ? ORDER BY id LIMIT ?").bind(utc.from,utc.to,MAX+1),
 ];
 const result=await db.batch<Raw>(statements);
 if(result.some(x=>x.results.length>MAX))throw new Error("Too many records for this range. Choose a shorter range; nothing was exported.");
 const bucket=(env as unknown as {BUCKET?:R2Bucket}).BUCKET;
 const visits=result[1].results;
 // Bounded parallel reads; no object contents are downloaded or returned.
 for(let i=0;i<visits.length;i+=12)await Promise.all(visits.slice(i,i+12).map(async v=>{
  v.receipt_present=false;
  if(Number(v.grocery_cents)>0&&typeof v.receipt_key==="string"&&v.receipt_key&&bucket){
    try{const object=await bucket.head(v.receipt_key);v.receipt_present=Boolean(object&&object.size>0);}catch{}
  }
 }));
 const rows=[...result[0].results.map(paymentEvidence),...visits.flatMap(visitEvidence),...result[2].results.map(requestEvidence),...result[3].results.map(timeEvidence)].filter(r=>r.date>=a&&r.date<=b).sort((x,y)=>y.date.localeCompare(x.date)||x.sourceId.localeCompare(y.sourceId));
 return {range,rows,totals:ledgerTotals(rows)};
}
export async function rowFingerprint(row:LedgerRow){const payload=mockPayload(row);return payload?sha256Hex(payload):null;}
export async function accountingMockStatuses(rows:LedgerRow[]){
 const db=database(),ids=new Set(rows.map(r=>r.sourceId));
 const result=await db.prepare("SELECT source_id, fingerprint, status FROM accounting_mock_outbox").all<{source_id:string;fingerprint:string;status:string}>();
 const seen=new Map(result.results.filter(r=>ids.has(r.source_id)).map(r=>[r.source_id,r]));
 return Promise.all(rows.map(async row=>{
  const fingerprint=await rowFingerprint(row), prior=seen.get(row.sourceId);
  return {sourceId:row.sourceId,fingerprint,status:prior?(prior.fingerprint===fingerprint?prior.status:"mismatch"):fingerprint?"ready":"not_eligible"};
 }));
}
/** Same source ID always targets the same independent mock record. Immutable payload and fingerprint are never overwritten. */
export async function syncAccountingMock(row:LedgerRow,expectedFingerprint:string,action:"sync"|"reconcile"){
 const db=database(),payload=mockPayload(row),fingerprint=payload?await sha256Hex(payload):null,key=row.sourceId;
 if(!payload||!fingerprint||expectedFingerprint!==fingerprint)return {ok:false,status:"mismatch",error:"Current evidence differs from the approved snapshot. Refresh and review."} as const;
 const now=new Date().toISOString();
 const prior=await db.prepare("SELECT fingerprint,payload,status FROM accounting_mock_outbox WHERE source_id=?").bind(key).first<{fingerprint:string;payload:string;status:string}>();
 if(!prior&&action==="reconcile")return {ok:false,status:"not_started",error:"No mock outbox record exists."} as const;
 if(action==="sync")await db.prepare("INSERT OR IGNORE INTO accounting_mock_outbox(source_id,fingerprint,payload,status,created_at,updated_at) VALUES(?,?,?,'pending',?,?)").bind(key,fingerprint,payload,now,now).run();
 const out=await db.prepare("SELECT fingerprint,payload,status FROM accounting_mock_outbox WHERE source_id=?").bind(key).first<{fingerprint:string;payload:string;status:string}>();
 const set=async(status:string)=>db.prepare("UPDATE accounting_mock_outbox SET status=?,updated_at=? WHERE source_id=? AND (status<>'mismatch' OR ?='mismatch')").bind(status,now,key,status).run();
 if(!out||out.fingerprint!==fingerprint||out.payload!==payload||out.status==="mismatch"){
  if(out)await set("mismatch");
  return {ok:false,status:"mismatch",error:"Source changed or previously mismatched. No mock record replaced; review required."} as const;
 }
 const destId="mock-"+(await sha256Hex(key)).slice(0,24);
 if(action==="sync"&&out.status!=="mock_verified")await db.prepare("INSERT OR IGNORE INTO accounting_mock_destination(source_id,fingerprint,payload,destination_id,created_at) VALUES(?,?,?,?,?)").bind(key,fingerprint,payload,destId,now).run();
 const dest=await db.prepare("SELECT fingerprint,payload,destination_id FROM accounting_mock_destination WHERE source_id=?").bind(key).first<{fingerprint:string;payload:string;destination_id:string}>();
 // Missing record after a confirmed write is a mismatch, not permission to create a replacement.
 if(!dest&&out.status==="pending"&&action==="reconcile")return {ok:false,status:"pending",error:"No destination record yet. Retry the same immutable snapshot."} as const;
 const status=mockResult(payload,dest&&dest.fingerprint===fingerprint&&dest.destination_id===destId?dest.payload:null);
 const updated=await set(status);
 if(status==="mock_verified"&&updated.meta.changes!==1)return {ok:false,status:"mismatch",error:"Concurrent mismatch requires review. No replacement was made."} as const;
 return status==="mock_verified"?{ok:true,status,destinationId:destId}:{ok:false,status,error:"Mock destination does not exactly match the immutable snapshot. No replacement was made."};
}
