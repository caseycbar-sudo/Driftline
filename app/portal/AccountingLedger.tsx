"use client";
import { useEffect,useState } from "react";
import { businessDate, type LedgerRow } from "../accounting-core";
import "./AccountingLedger.css";
type MockStatus={sourceId:string;fingerprint:string|null;status:string};
type Ledger={rows:LedgerRow[];totals:{sandboxCashCents:number;productionCashCents:number;serviceDeliveryCandidateCents:number;groceryReceiptCents:number;chefPayCandidateCents:number;reviewCount:number;proposalCount:number;timeRecordCount:number};mockEnabled:boolean;mockStatuses:MockStatus[]};
const usd=(c:number|null)=>c===null?"Not recorded":(c/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const kindLabels:Record<LedgerRow["kind"],string>={cash_receipt:"Recorded cash",service_delivered:"Delivered service",groceries_receipt:"Grocery receipt",chef_pay_candidate:"Chef pay candidate",time_record:"Time or mileage",proposal:"Quote / request",payment_review:"Payment review",visit_review:"Visit review"};
const mockLabels:Record<string,string>={ready:"Ready to simulate",not_eligible:"Not eligible",pending:"Pending mock review",mock_verified:"Mock verified",mismatch:"Mismatch: review",not_started:"Not started"};
const dateToday=()=>businessDate(new Date().toISOString());
export default function AccountingLedger(){
 const [from,setFrom]=useState(()=>dateToday().slice(0,4)+"-01-01"),[to,setTo]=useState(dateToday),[range,setRange]=useState({from,to});
 const [ledger,setLedger]=useState<Ledger|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[loading,setLoading]=useState(true),[busy,setBusy]=useState("");
 const [refresh,setRefresh]=useState(0);
 const query=new URLSearchParams(range).toString();
 // The committed range owns its request. Cancel obsolete requests on range or refresh change.
 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try{
    const r=await fetch("/api/admin/accounting?"+query,{cache:"no-store",signal:controller.signal}),b=await r.json();
    if(controller.signal.aborted)return;
    if(!r.ok)throw new Error(b.error||"Could not load records.");
    setLedger(b);setError("");
   }catch(e){
    if(controller.signal.aborted)return;
    setLedger(null);setError(e instanceof Error?e.message:"Could not load records.");
   }finally{if(!controller.signal.aborted)setLoading(false);}
  }
  void load();
  return ()=>controller.abort();
 },[query,refresh]);
 function refreshLedger(){setLoading(true);setError("");setRefresh(n=>n+1);}
 async function runMock(m:MockStatus,action:"sync"|"reconcile"){
  if(!m.fingerprint||busy)return;
  setBusy(m.sourceId);setNotice("");setError("");
  try{
   const r=await fetch("/api/admin/accounting",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...range,sourceId:m.sourceId,fingerprint:m.fingerprint,action})}),b=await r.json();
   setNotice(r.ok?"Mock destination exactly matches the evidence snapshot. No accounting provider was contacted.":b.error||"Mock state could not be verified. Review before retrying.");
  }catch{setNotice("Mock result uncertain. Refresh and reconcile before retrying.");}
  finally{refreshLedger();setBusy("");}
 }
 const statusMap=new Map(ledger?.mockStatuses.map(s=>[s.sourceId,s])||[]);
 return <div className="accounting-ledger"><header><h2>Accounting evidence</h2><p>Review the records behind billing, grocery receipts, delivered services and chef compensation. This is not a general ledger, QuickBooks posting, or a profit statement.</p></header>
  <form className="acct-range" onSubmit={e=>{e.preventDefault();setLedger(null);setNotice("");setRange({from,to});refreshLedger();}}>
   <label>From<input type="date" value={from} required onChange={e=>setFrom(e.target.value)}/></label><label>Through<input type="date" value={to} required onChange={e=>setTo(e.target.value)}/></label><button type="submit" disabled={loading||!!busy}>Load records</button>
  </form>
  {error&&<p className="acct-alert" role="alert">{error}</p>}{notice&&<p className="acct-notice" role="status">{notice}</p>}
  {loading?<p role="status">Loading recorded evidence…</p>:ledger&&<>
   <div className="acct-export"><a href={"/api/admin/accounting?"+query+"&format=csv"} download>Export CSV</a><a href={"/api/admin/accounting?"+query+"&format=json"} download>Export JSON</a><small>Oregon business dates; UTC source timestamps and USD cents in the files. No card information, addresses or customer emails.</small></div>
   <p className="acct-note"><strong>Separate evidence totals. Do not add these together.</strong> Cash and delivered service may be the same visit. Grocery receipts are actual receipt evidence, not assumed business expense. Chef pay is a recorded amount for review, not a verified wage or payout.</p>
   <dl className="acct-totals"><div><dt>Processor receipts (production)</dt><dd>{usd(ledger.totals.productionCashCents)}</dd></div><div><dt>Processor receipts (sandbox)</dt><dd>{usd(ledger.totals.sandboxCashCents)}</dd></div><div><dt>Service delivery candidate</dt><dd>{usd(ledger.totals.serviceDeliveryCandidateCents)}</dd></div><div><dt>Stored grocery receipts</dt><dd>{usd(ledger.totals.groceryReceiptCents)}</dd></div><div><dt>Chef compensation candidate</dt><dd>{usd(ledger.totals.chefPayCandidateCents)}</dd></div><div><dt>Needs review</dt><dd>{ledger.totals.reviewCount}</dd></div></dl>
   <p className="acct-note">{ledger.totals.proposalCount} quotes/requests and {ledger.totals.timeRecordCount} time records are shown separately. No refund, payout, tax, processing fee, or cost is estimated from missing data.</p>
   <div className="acct-adapter"><strong>{ledger.mockEnabled?"Local mock adapter only":"Accounting adapter disconnected"}</strong><p>{ledger.mockEnabled?"Simulate one immutable evidence snapshot in the local fake destination. Replay is idempotent; a mismatch requires review. No QuickBooks connection, real money, or external posting.":"CSV and JSON review only. No QuickBooks company, OAuth connection, or external accounting posting is configured."}</p></div>
   {!ledger.rows.length?<p>No evidence in these dates.</p>:<ul className="acct-list">{ledger.rows.map(r=>{const mock=statusMap.get(r.sourceId);return <li key={r.sourceId}><div className="acct-row-top"><div><strong>{kindLabels[r.kind]}</strong><span>{r.date} · {r.sourceId}</span></div><b>{usd(r.amountCents)}</b></div><div className="acct-row-details"><span className="acct-state">{r.status.replaceAll("_"," ")}</span>{r.environment&&<span className="acct-state">{r.environment}</span>}{r.minutes!==null&&<span>{r.minutes} recorded minutes</span>}{r.mileageHundredths!==null&&r.mileageHundredths>0&&<span>{(r.mileageHundredths/100).toFixed(2)} recorded miles</span>}{r.serviceCents!==null&&<span>Service split {usd(r.serviceCents)}</span>}{r.groceryCents!==null&&<span>Grocery split {usd(r.groceryCents)}</span>}</div><p>{r.evidence}</p>
    {mock&&<div className="acct-mock"><span>{mockLabels[mock.status]||mock.status}</span>{mock.fingerprint&&mock.status==="ready"&&<button disabled={!!busy} onClick={()=>void runMock(mock,"sync")}>Simulate snapshot</button>}{mock.fingerprint&&mock.status==="pending"&&<button disabled={!!busy} onClick={()=>void runMock(mock,"sync")}>Retry same snapshot</button>}{mock.fingerprint&&["pending","mock_verified"].includes(mock.status)&&<button disabled={!!busy} onClick={()=>void runMock(mock,"reconcile")}>Reconcile mock</button>}</div>}
   </li>})}</ul>}
  </>}
 </div>;
}
