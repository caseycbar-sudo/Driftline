"use client";
import {useRef,useState,type FormEvent} from "react";
import Link from "next/link";
const initial={fullName:"",email:"",phone:"",town:"",experience:"",availability:"",consentToContact:false};
export default function ApplicationForm(){
  const [form,setForm]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState(""),[received,setReceived]=useState(false);
  const pending=useRef(false),receipt=useRef<HTMLDivElement>(null);
  const update=(key:keyof typeof initial,value:string|boolean)=>setForm(previous=>({...previous,[key]:value}));
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(pending.current)return;
    pending.current=true;setBusy(true);setError("");
    try{
      const response=await fetch("/api/chef-applications",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(form)});
      const data=await response.json().catch(()=>null);
      if(!response.ok||!data?.received)throw Error(data?.error||"The application couldn’t be saved. Please try again.");
      setReceived(true);setForm(initial);requestAnimationFrame(()=>receipt.current?.focus());
    }catch(reason){setError(reason instanceof Error?reason.message:"Please try again.")}
    finally{pending.current=false;setBusy(false)}
  }
  if(received)return <div className="chef-apply-receipt" ref={receipt} tabIndex={-1} role="status"><h3>Thank you. We have your application.</h3><p>Casey can review the information you sent. This is not an offer of work or a staff account. If there’s a fit, we’ll discuss next steps with you.</p><Link href="/">Back to Driftline →</Link></div>;
  return <form className="chef-apply-form" method="post" action="/api/chef-applications" onSubmit={submit}>
    <label htmlFor="applicant-name">Full name<input id="applicant-name" name="fullName" required autoComplete="name" maxLength={100} value={form.fullName} onChange={event=>update("fullName",event.target.value)}/></label>
    <label htmlFor="applicant-email">Email<input id="applicant-email" name="email" required type="email" autoComplete="email" maxLength={200} value={form.email} onChange={event=>update("email",event.target.value)}/></label>
    <label htmlFor="applicant-phone">Phone (optional)<input id="applicant-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} value={form.phone} onChange={event=>update("phone",event.target.value)}/></label>
    <label htmlFor="applicant-town">Town<input id="applicant-town" name="town" required autoComplete="address-level2" maxLength={100} value={form.town} onChange={event=>update("town",event.target.value)} placeholder="Astoria, Warrenton, etc."/></label>
    <label htmlFor="applicant-experience">Cooking experience<textarea id="applicant-experience" name="experience" required rows={5} minLength={10} maxLength={900} value={form.experience} onChange={event=>update("experience",event.target.value)} placeholder="Tell us about kitchens or cooking roles you've worked in."/></label>
    <label htmlFor="applicant-availability">Availability<textarea id="applicant-availability" name="availability" required rows={3} maxLength={500} value={form.availability} onChange={event=>update("availability",event.target.value)} placeholder="Which days or hours work for you?"/></label>
    <label className="chef-apply-consent"><input type="checkbox" name="consentToContact" value="yes" required checked={form.consentToContact} onChange={event=>update("consentToContact",event.target.checked)}/>Driftline may contact me about this application.</label>
    <p className="chef-apply-privacy">Only applicant contact details and the short experience and availability notes are needed here. No document uploads.</p>
    {error&&<p role="alert" className="chef-apply-error">{error}</p>}
    <button type="submit" disabled={busy}>{busy?"Sending application…":"Send application →"}</button>
  </form>;
}
