"use client";
import {useCallback,useEffect,useState,type FormEvent} from "react";
import type {ChefApplication} from "../../db/chef-applications";
import {APPLICATION_STATUSES,CLASSIFICATIONS,TAX_DOCUMENT_STATUSES,CREDENTIAL_STATUSES,ORIENTATION_STATUSES,type ChefReview} from "../chef-application-core";
import "./ChefApplications.css";
import {PUBLIC_CHEF_APPLICATIONS_OPEN} from "../release-gates";
const labels:Record<string,string>={pending:"Pending review",approved:"Approved for onboarding review",declined:"Declined",unreviewed:"Not reviewed",employee:"Employee (owner reviewed)",contractor:"Independent contractor (owner reviewed)",not_reviewed:"Not reviewed",secure_collection_needed:"Secure collection needed",verified_externally:"Verified outside this application",not_applicable_reviewed:"Not applicable (owner reviewed)",follow_up:"Follow-up needed",not_started:"Not started",planned:"Planned",completed:"Completed"};
const reviewOf=(a:ChefApplication):ChefReview=>({status:a.status,classification:a.classification,taxDocumentStatus:a.taxDocumentStatus,credentialsStatus:a.credentialsStatus,orientationStatus:a.orientationStatus});
export default function ChefApplications({onOpenRoster}:{onOpenRoster?:()=>void}={}){
  const [applications,setApplications]=useState<ChefApplication[]>([]),[selected,setSelected]=useState<number>(),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const load=useCallback(async()=>{setLoading(true);setError("");try{const res=await fetch("/api/admin/chef-applications",{cache:"no-store"}),data=await res.json();if(!res.ok)throw Error(data.error||"Couldn’t load applications.");setApplications(data.applications)}catch(e){setError(e instanceof Error?e.message:"Couldn’t load applications.")}finally{setLoading(false)}},[]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer)},[load]);
  const current=applications.find(a=>a.id===selected);
  return <section aria-label="Chef applications" className="chef-applications">
    <header className="chef-applications-head"><div><small>TEAM ONBOARDING</small><h2>Chef applications</h2><p>Review interested cooks before separately activating staff access. Approved applications do not create staff accounts or jobs.</p></div><button onClick={()=>void load()} disabled={loading}>Refresh</button></header>
    {!PUBLIC_CHEF_APPLICATIONS_OPEN&&<p className="chef-app-notice" role="status">Online applications are closed until the intake and privacy review is approved. You can still review any existing records here.</p>}
    {error&&<p className="chef-app-error" role="alert">{error}</p>}{notice&&<p className="chef-app-notice" role="status">{notice}</p>}
    {loading?<p role="status">Loading applications…</p>:applications.length===0?<p>No applications yet.</p>:<div className="chef-app-grid">
      <div className="chef-app-list" aria-label="Recent chef applications">{applications.map(a=><button key={a.id} type="button" aria-pressed={a.id===selected} onClick={()=>{setSelected(a.id);setNotice("")}}><strong>{a.fullName}</strong><span>{a.town}</span><small>{labels[a.status]||a.status} · {new Date(a.createdAt).toLocaleDateString("en-US")}</small></button>)}</div>
      {current?<Review key={current.id+":"+current.updatedAt} item={current} onOpenRoster={onOpenRoster} updated={a=>{setApplications(prev=>prev.map(p=>p.id===a.id?a:p));setNotice("Application review saved. No staff account, employment offer or assignment was created.")}}/>:<p className="chef-app-empty">Choose an application to review.</p>}
    </div>}
    <p className="chef-app-foot">Application records are private to owners. Tax forms, identification and sensitive employment documents must stay in a separate secure process. Never upload or paste them here.</p>
  </section>;
}
function Review({item,updated,onOpenRoster}:{item:ChefApplication;updated:(application:ChefApplication)=>void;onOpenRoster?:()=>void}){
  const [form,setForm]=useState(reviewOf(item)),[confirmDecision,setDecision]=useState(false),[confirmClassification,setClassification]=useState(false),[confirmTaxStatus,setTax]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const statusChanged=form.status!==item.status,classificationChanged=form.classification!==item.classification,taxChanged=form.taxDocumentStatus!==item.taxDocumentStatus;
  const ready=(!statusChanged||confirmDecision)&&(!classificationChanged||confirmClassification)&&(!taxChanged||confirmTaxStatus);
  const setField=(key:keyof ChefReview,value:string)=>{setForm(prev=>({...prev,[key]:value}));setError("");if(key==="status")setDecision(false);if(key==="classification")setClassification(false);if(key==="taxDocumentStatus")setTax(false)};
  async function save(event:FormEvent){event.preventDefault();if(busy||!ready)return;setBusy(true);setError("");try{const res=await fetch("/api/admin/chef-applications",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:item.id,expectedUpdatedAt:item.updatedAt,...form,confirmDecision,confirmClassification,confirmTaxStatus})});const data=await res.json();if(!res.ok)throw Error(data.error||"Couldn’t save review.");updated(data.application)}catch(e){setError(e instanceof Error?e.message:"Couldn’t save review.")}finally{setBusy(false)}}
  const select=(key:keyof ChefReview,label:string,choices:readonly string[])=><label>{label}<select value={form[key]} onChange={event=>setField(key,event.target.value)}>{choices.map(value=><option key={value} value={value}>{labels[value]||value}</option>)}</select></label>;
  const canHandoff=item.status==="approved"&&Boolean(item.reviewedAt)&&item.classification!=="unreviewed"&&Boolean(item.classificationReviewedAt)&&item.credentialsStatus==="verified_externally"&&item.orientationStatus==="completed"&&["verified_externally","not_applicable_reviewed"].includes(item.taxDocumentStatus)&&Boolean(item.taxStatusReviewedAt);
  return <div className="chef-app-review">
    <header><h3>{item.fullName}</h3><p>{item.town} · {item.email}{item.phone?" · "+item.phone:""}</p></header>
    <dl className="chef-app-details"><dt>Cooking experience</dt><dd>{item.experience}</dd><dt>Availability</dt><dd>{item.availability}</dd></dl>
    <form onSubmit={save} className="chef-app-review-form">
      <fieldset><legend>Application decision</legend>{select("status","Application status",APPLICATION_STATUSES)}{statusChanged&&<label className="chef-app-check"><input type="checkbox" checked={confirmDecision} onChange={event=>setDecision(event.target.checked)}/>I’m confirming this application review decision; this is not an employment offer or system access.</label>}{item.reviewedAt&&<p>Last decision reviewed {new Date(item.reviewedAt).toLocaleString("en-US")} by {item.reviewedBy}</p>}</fieldset>
      <fieldset><legend>Owner-only onboarding checklist</legend>
        {select("classification","Worker classification",CLASSIFICATIONS)}
        <p>Classification requires the owner’s own factual review and appropriate professional guidance. This website does not determine employment status.</p>
        {classificationChanged&&<label className="chef-app-check"><input type="checkbox" checked={confirmClassification} onChange={event=>setClassification(event.target.checked)}/>I reviewed the classification independently with appropriate guidance.</label>}
        {item.classificationReviewedAt&&<p>Classification last reviewed {new Date(item.classificationReviewedAt).toLocaleString("en-US")} by {item.classificationReviewedBy}</p>}
        {select("taxDocumentStatus","External tax paperwork status",TAX_DOCUMENT_STATUSES)}
        <p>Track only status here. Keep any required forms, tax IDs and payroll records in a secure external process.</p>
        {taxChanged&&<label className="chef-app-check"><input type="checkbox" checked={confirmTaxStatus} onChange={event=>setTax(event.target.checked)}/>I checked the paperwork status outside this website.</label>}
        {item.taxStatusReviewedAt&&<p>Tax status last reviewed {new Date(item.taxStatusReviewedAt).toLocaleString("en-US")} by {item.taxStatusReviewedBy}</p>}
        {select("credentialsStatus","Credentials check",CREDENTIAL_STATUSES)}
        {select("orientationStatus","Orientation",ORIENTATION_STATUSES)}
      </fieldset>
      {error&&<p role="alert" className="chef-app-error">{error}</p>}
      <button type="submit" disabled={busy||!ready}>{busy?"Saving…":"Save review"}</button>
    </form>
    {canHandoff&&onOpenRoster&&<div className="chef-app-handoff"><p>Checklist recorded. Verify the applicant’s identity separately, then use the existing roster to invite them manually. Confirm the exact email above; no account has been created here.</p><button type="button" onClick={onOpenRoster}>Open staff roster →</button></div>}
  </div>;
}
