"use client";

import { FormEvent, useState, useRef } from "react";
import { submitInquiry } from "../submit-inquiry";
import { useFoodIdeas, readFoodIdeas, foodIdeasDetails } from "../public-shortlist";
import FoodIdeas from "../FoodIdeas";

const topics = [
 ["weekly","Weekly meal prep","Meals throughout the week"],
 ["dinner","Private chef dinner","A dinner or special occasion"],
 ["catering","Catering","A private event or gathering"],
 ["unsure","Something else","I'm not sure yet"],
 ["market","Sunday Market","Sunday Market"],
] as const;
export type About = (typeof topics)[number][0];

const prompts:Record<About,string>={
 weekly:"What would make meals during the week easier for you?",
 dinner:"What kind of dinner do you have in mind?",
 catering:"What are you gathering for?",
 unsure:"Tell me what's on your mind. We can figure it out together.",
 market:"What would you like to know about the Sunday Market?",
};

function optionalLine(label:string,value:FormDataEntryValue|undefined){
 const clean=String(value??"").replace(/\s+/g," ").trim();
 return clean ? `${label}: ${clean}` : "";
}

function ExtraQuestions({topic}:{topic:About}){
 return <>
   {topic==="weekly"&&<div className="cv-fields">
     <label>People to cook for<select name="household" defaultValue=""><option value="">Not sure yet</option><option>One</option><option>Two</option><option>Three or four</option><option>Five or six</option><option>Seven or more</option></select></label>
     <label>How often?<select name="frequency" defaultValue=""><option value="">Not sure yet</option><option>Weekly</option><option>Every other week</option><option>Occasionally</option><option>One-time visit</option></select></label>
     <label style={{gridColumn:"1 / -1"}}>Foods or preferences (optional)<input name="foodPreferences" maxLength={200} placeholder="e.g. No cilantro"/></label>
   </div>}
   {(topic==="dinner"||topic==="catering")&&<div className="cv-fields">
     <label>Rough date or season<input name="roughDate" maxLength={80} placeholder="e.g. A Saturday in June"/></label>
     <label>About how many people?<input name="roughGuests" maxLength={40} placeholder="e.g. 8–12"/></label>
     <label style={{gridColumn:"1 / -1"}}>Occasion<input name="gathering" maxLength={120} placeholder="e.g. Birthday or dinner with friends"/></label>
   </div>}
   <div className="cv-fields"><label>Town or ZIP<input name="town" maxLength={100} autoComplete="address-level2"/></label><label>Phone<input type="tel" name="phone" autoComplete="tel" maxLength={40}/></label></div>
 </>;
}

export default function ContactForm({initial="unsure"}:{initial?:About}) {
 const [topic,setTopic]=useState<About>(initial);
 const [state,setState]=useState<"idle"|"saving"|"done"|"error">("idle");
 const [error,setError]=useState("");
 const [badField,setBadField]=useState<string>();
 const receipt=useRef<HTMLDivElement>(null);
 const ideas=useFoodIdeas();
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(state==="saving")return;const f=e.currentTarget;
  const form=Object.fromEntries(new FormData(f));
  const selected=topics.find(x=>x[0]===topic)??topics[3];
  const message=String(form.details??"").trim();
  const planning=topic==="weekly"?[
   optionalLine("People to cook for",form.household),optionalLine("Frequency",form.frequency),optionalLine("Food preferences",form.foodPreferences),
  ]:topic==="dinner"||topic==="catering"?[
   optionalLine("Approximate date",form.roughDate),optionalLine("Approximate guests",form.roughGuests),optionalLine("Occasion",form.gathering),
  ]:[];
  const details=[message||(topic==="unsure"?"I'd like some help figuring out what would work for me.":"I'd like to have a conversation about "+selected[2].toLowerCase()+"."), ...planning, optionalLine("Town or ZIP",form.town), foodIdeasDetails(readFoodIdeas())].filter(Boolean).join("\n");
  if(details.length>2000){setState("error");setError("Your note and food ideas are too long to send together. Shorten the note or planning details, or remove a few ideas.");return}
  setState("saving");setError("");setBadField(undefined);
  const result=await submitInquiry({fullName:form.fullName,email:form.email,phone:form.phone,website:form.website,details,occasion:selected[1],inquiryType:"general"});
  if(result.ok){f.reset();setState("done");requestAnimationFrame(()=>receipt.current?.focus());return}
  setError(result.error);setBadField(result.field);setState("error");
  if(result.field)(f.elements.namedItem(result.field) as HTMLElement|null)?.focus();
 }
 if(state==="done")return <div className="cv-receipt" ref={receipt} tabIndex={-1} role="status"><p className="cv-kicker">Request received</p><h3>Your message is saved.</h3><p>Casey will follow up with you about what you need. Nothing has been booked and there’s no payment due.</p><a href="/cookbook">Keep exploring dishes ↗</a></div>;
 return <form onSubmit={submit} className="cv-form">
   <div className="cv-fields">
     <label>Your name <small>(required)</small><input required name="fullName" autoComplete="name" maxLength={120} aria-invalid={badField==="fullName"||undefined}/></label>
     <label>Email <small>(required)</small><input required name="email" type="email" autoComplete="email" maxLength={200} aria-invalid={badField==="email"||undefined}/></label>
   </div>
   <label>What are you looking for?<select name="about" value={topic} onChange={e=>setTopic(e.target.value as About)}>{topics.map(t=><option key={t[0]} value={t[0]}>{t[2]}</option>)}</select></label>
   <label>{prompts[topic]} <small>(optional)</small><textarea name="details" rows={3} maxLength={600} aria-invalid={badField==="details"||undefined}/></label>
   <details className="cv-more"><summary>{topic==="weekly"||topic==="dinner"||topic==="catering"?"Share a few planning details (optional)":"Add your town, ZIP or phone (optional)"}</summary><ExtraQuestions topic={topic}/></details>
   {ideas.length>0&&<FoodIdeas reviewOnly/>}
   <div className="cv-trap" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off"/></div>
   <button disabled={state==="saving"} className="cv-button">{state==="saving"?"Sending…":"Send a note to Casey"} <span aria-hidden="true">↗</span></button>
   {state==="error"&&<p className="cv-error" role="alert">{error}</p>}
   <small>No account, date or payment needed. This starts a conversation.</small>
 </form>
}
