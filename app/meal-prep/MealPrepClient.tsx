"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import { dollars, mealPrepPlanPath, quoteBookedMealPrep, MIN_MEALS, MAX_MEALS, MIN_MEAL_PEOPLE, MAX_MEAL_PEOPLE } from "../pricing-core";
import { SERVICE_CITIES, isDessertCategory } from "../request-core";
import { submitInquiry } from "../submit-inquiry";
import "../home.css";
import "../coast-edition.css";
import "./kitchen.css";
import {useFoodIdeas,toggleFoodIdea,readFoodIdeas,foodIdeasDetails,MAX_IDEAS} from "../public-shortlist";
import FoodIdeas from "../FoodIdeas";
import FoodMosaic from "../FoodMosaic";

type Dish = {id:number; title:string; category:string; description:string; dietary:string[]; allergens:string[]; searchTerms:string};
const seq = (a:number,b:number) => Array.from({length:b-a+1},(_,i)=>i+a);
const DRAFT = "driftline:kitchen-menu:v1";
const tabs = ["Poultry","Beef, Pork & Lamb","Seafood","Vegetarian","Desserts"];
const nice = (s:string) => s === "Beef, Pork & Lamb" ? "Meat" : s;
const arrow = <span aria-hidden="true">↗</span>;
const anchor = <span aria-hidden="true">↓</span>;
const noDash = (s:string) => s.replace(/\s*\u2014\s*/g,", ");

function photo(src:string,alt:string,hero=false) {
  return <img src={src+'.webp'} srcSet={src+'-sm.webp 640w, '+src+'.webp '+(hero?'1400w':'1050w')} sizes={hero?"(min-width: 820px) 52vw, 100vw":"(min-width: 820px) 32vw, 95vw"} width={hero?1400:1050} height={hero?1120:1400} alt={alt} loading={hero?'eager':'lazy'} fetchPriority={hero?"high":"auto"} decoding="async"/>;
}

export default function Kitchen({dishes}:{dishes:Dish[]}) {
 const [count,setCount]=useState(MIN_MEALS),[people,setPeople]=useState(MIN_MEAL_PEOPLE);
 const ideas=useFoodIdeas();
 const [hydrated,setHydrated]=useState(false),[type,setType]=useState("All"),[search,setSearch]=useState(""),[limit,setLimit]=useState(5);
 const [status,setStatus]=useState(""),[sending,setSending]=useState(false),[error,setError]=useState(""),[receipt,setReceipt]=useState("");
 const [signedIn,setSignedIn]=useState(false);
 const nameRef=useRef<HTMLInputElement>(null),emailRef=useRef<HTMLInputElement>(null),receiptRef=useRef<HTMLDivElement>(null),estimateRef=useRef<HTMLDetailsElement>(null);
 const chosen=ideas.filter(d=>d.side==="meal-prep").map(idea=>dishes.find(d=>d.id===idea.id)).filter((d):d is Dish=>!!d);
 const selected=[...chosen.filter(d=>!isDessertCategory(d.category)).slice(0,MAX_MEALS),...chosen.filter(d=>isDessertCategory(d.category)).slice(0,1)];
 const ids=selected.map(d=>d.id),picked=new Set(chosen.map(d=>d.id));
 const entrees=selected.filter(d=>!isDessertCategory(d.category)).length;
 const quote=quoteBookedMealPrep(Math.max(count,entrees),people)!;
 const fee=dollars(quote.totalCents);
 const plan=mealPrepPlanPath(quote.meals,people)+(ids.length?'&items='+ids.join(','):'');
 useEffect(()=>{
   // Browser-only storage cannot be read during server rendering. Restore it in
   // the next browser frame; do not overwrite the saved draft before it loads.
   const frame=requestAnimationFrame(()=>{
     try {const saved=JSON.parse(sessionStorage.getItem(DRAFT)||"null");
       if(saved&&quoteBookedMealPrep(saved.count,saved.people)){setCount(saved.count);setPeople(saved.people)}
     }catch{}
     setHydrated(true);
   });
   return ()=>cancelAnimationFrame(frame);
 },[]);
 useEffect(()=>{
   fetch("/api/session",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(s=>{if(s?.signedIn){setSignedIn(true);if(nameRef.current&&!nameRef.current.value&&s.fullName&&!s.fullName.includes("@"))nameRef.current.value=s.fullName;if(emailRef.current&&!emailRef.current.value&&s.email)emailRef.current.value=s.email}}).catch(()=>{});
 },[]);
 useEffect(()=>{if(hydrated){try{sessionStorage.setItem(DRAFT,JSON.stringify({count,people}))}catch{}}},[count,people,hydrated]);
 useEffect(()=>{if(receipt)receiptRef.current?.focus()},[receipt]);
 // Explicit pricing and quote-booking links reveal the optional estimator.
 // The normal page stays closed, regardless of a previously saved menu draft.
 useEffect(()=>{
   const reveal=()=>{
     const hash=window.location.hash;
     if(hash!=="#pricing"&&hash!=="#booking")return;
     if(estimateRef.current)estimateRef.current.open=true;
     requestAnimationFrame(()=>document.getElementById(hash.slice(1))?.scrollIntoView({block:"start"}));
   };
   reveal();window.addEventListener("hashchange",reveal);
   return ()=>window.removeEventListener("hashchange",reveal);
 },[]);
 function openEstimate(){if(estimateRef.current)estimateRef.current.open=true}
 const categories=Array.from(new Set([...tabs.filter(t=>dishes.some(d=>d.category===t)),...dishes.map(d=>d.category)]));
 const filtered=dishes.filter(d=>(type==="All"||d.category===type)&&[d.title,d.description,d.category,d.searchTerms,...d.dietary].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
 const first=categories.map(c=>filtered.find(d=>d.category===c)).filter((d):d is Dish=>!!d);
 const shown = type==="All"&&!search.trim()?[...first,...filtered.filter(d=>!first.some(x=>x.id===d.id))]:filtered;
 function toggle(d:Dish){
   const action=toggleFoodIdea({id:d.id,title:d.title,category:d.category,side:"meal-prep"});
   setStatus(action==="added"?"Added "+d.title+" to your food ideas.":action==="removed"?"Removed "+d.title+".":"Your list has "+MAX_IDEAS+" ideas. Remove one to make room.");
 }
 function updateCount(n:number){if(n<entrees){setStatus("Remove a selected entrée before lowering the meal count.");return}setCount(n)}
 async function inquire(e:FormEvent<HTMLFormElement>){
   e.preventDefault();if(sending)return;const f=e.currentTarget; const form=Object.fromEntries(new FormData(f));
   const menu=foodIdeasDetails(readFoodIdeas());
   const details=[menu,form.note].filter(Boolean).join("\n");if(details.length>2000){setError("Your note and food ideas are too long to send together. Shorten the note or remove a few ideas.");return}
   setError("");setSending(true);
   const result=await submitInquiry({...form,details,inquiryType:"meal_prep",packageName:quote.packageName});setSending(false);
   if(!result.ok){setError(result.error); if(result.field)(f.elements.namedItem(result.field) as HTMLElement|null)?.focus();return}
   setReceipt(quote.packageName+" · "+fee+" service, plus groceries");f.reset();
 }
 return <main className="kitchen">
   <SiteHeader current="/meal-prep"/>
   <section className="k-hero" aria-labelledby="k-title">
     <div className="k-hero-copy"><div className="k-label"><i/> Astoria &amp; Warrenton, Oregon</div><h1 id="k-title">In-home meal prep.<br/><em>Dinner’s sorted.</em></h1>
       <p>I’m Casey. We plan your weekly meals together, then your Driftline chef shops, cooks in your home kitchen, stocks the fridge and cleans up. Dinner without the dishes in the sink.</p>
       <div className="k-actions"><a className="k-btn" href="/contact?about=weekly#message">Talk to Casey {arrow}</a><a className="k-link" href="#menu">See what we cook {anchor}</a></div>
       <div className="k-hero-foot"><strong>From {dollars(quoteBookedMealPrep(2,2)!.totalCents)} per visit, plus groceries</strong><span>Two meals for two people · Groceries at receipt cost</span></div>
     </div>
     <figure className="k-hero-image">{photo("/cookbook/mp/herb-roasted-chicken-thighs-with-broccoli-and-red-peppers","Herb-roasted chicken, broccoli and red peppers in a prepared meal container",true)}<figcaption><span>Meal prep inspiration · MealPro / Unsplash</span> Herb-roasted chicken, broccoli &amp; red peppers</figcaption></figure>
   </section>
   <div className="k-area"><span>Oregon’s North Coast</span><p>{SERVICE_CITIES.join("  /  ")}</p></div>
   <FoodMosaic variant="weekly" availableRecipeIds={dishes.map(d=>d.id)}/>
   <section className="k-section k-menu" id="menu" aria-labelledby="menu-title">
    <div className="k-label k-rule"><b>01</b> The menu</div>
    <div className="k-head"><h2 id="menu-title">Pick what <em>sounds good.</em></h2><p>Look through the {dishes.length} meal-prep recipes. Save whatever interests you, without an account. We can decide on a menu together.</p></div>
    <div className="k-ideas-block"><FoodIdeas topic="weekly"/></div>
    <div className="k-work">
     <div className="k-dishes">
      <label className="k-search"><span aria-hidden="true">⌕</span><input aria-label="Search the meal menu" placeholder="Search a dish or ingredient" value={search} onChange={e=>{setSearch(e.target.value);setLimit(5)}}/>{search&&<button type="button" onClick={()=>{setSearch("");setLimit(5)}}>Clear</button>}</label>
      <div className="k-categories" role="group" aria-label="Dish types">{["All",...categories].map(t=><button key={t} aria-pressed={type===t} onClick={()=>{setType(t);setLimit(5)}}>{nice(t)}</button>)}</div>
      <ul className="k-list">{shown.slice(0,limit).map((d,i)=><li key={d.id}>
        <span className="k-index" aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
        <div><span className="k-dish-cat">{nice(d.category)}</span><h3><a href={'/cookbook?side=meal-prep&recipe='+d.id+'#recipe-detail'}>{d.title}</a></h3><p>{noDash(d.description)}</p><a className="k-detail" href={'/cookbook?side=meal-prep&recipe='+d.id+'#recipe-detail'}>Recipe &amp; allergens {arrow}</a></div>
        <button className="k-add" type="button" aria-pressed={picked.has(d.id)} onClick={()=>toggle(d)} aria-label={(picked.has(d.id)?"Remove ":"Add ")+d.title}><span aria-hidden="true">{picked.has(d.id)?"✓":"+"}</span></button>
      </li>)}</ul>
      {!shown.length&&<p role="status">No dishes matched. <button className="k-linebtn" onClick={()=>{setType("All");setSearch("");setLimit(5)}}>Show all dishes</button></p>}
      <p role="status" className="k-feedback">{status}</p>
      <div className="k-listfoot">{shown.length>limit&&<button type="button" onClick={()=>setLimit(limit+5)}>Show more dishes ↓</button>}<a className="k-detail" href="/cookbook?side=meal-prep">Open the full cookbook {arrow}</a></div>
     </div>
     <aside className="k-visit-guide" aria-labelledby="k-visit-title">
       <div className="k-label">What a visit includes</div><h3 id="k-visit-title">Dinner’s taken care of.</h3>
       <ul className="k-visit-steps">
         <li><strong>Plan</strong><span>We talk through what you like and what works for your household.</span></li>
         <li><strong>Shop</strong><span>Your chef gets the ingredients. You pay the actual grocery cost.</span></li>
         <li><strong>Cook</strong><span>Meals are prepared in your kitchen, packed and labeled.</span></li>
         <li><strong>Clean</strong><span>Your kitchen is cleaned up before your chef leaves.</span></li>
       </ul>
       <p className="k-visit-price"><strong>From $200 per visit, plus groceries.</strong><span>Two meals for two people.</span></p>
       <a className="k-btn" href="/contact?about=weekly#message">Talk to Casey {arrow}</a>
       <p className="k-visit-no-account">No account or commitment needed.</p>
       <a className="k-detail k-estimate-link" href="#pricing" onClick={openEstimate}>Estimate your visit {anchor}</a>
     </aside>
    </div>
   </section>
   <section className="k-note k-section" id="how">
     <figure>{photo("/gallery/chef-casey","Chef Casey Barella cooking in a kitchen")}<figcaption>Casey Barella · Oregon’s North Coast</figcaption></figure>
     <div><div className="k-label"><b>02</b> Who’s cooking</div><h2>Hi, I’m <em>Casey.</em></h2><p>You might know me from The Chowder Stop in Long Beach, or from the chowder stand at the Astoria Sunday Market. I’ve spent more than twenty years cooking for people on both sides of the counter.</p><p>Before a visit, we talk through what you like, what you can’t eat and who’s at the table. On cook day, the chef shops, cooks and labels your meals, then leaves your kitchen clean.</p><a className="k-detail" href="/our-story">More about Driftline {arrow}</a></div>
   </section>
   <section className="k-section k-book" aria-labelledby="k-contact-title">
     <div className="k-book-copy"><div className="k-label"><b>03</b> Let&apos;s talk</div><h2 id="k-contact-title">Let’s get dinner<br/><em>sorted.</em></h2><p>Tell me a bit about your week. We can figure out the right number of meals, dishes and a cook day together.</p><p className="k-book-price"><strong>From $200 per visit, plus groceries.</strong><br/>Two meals for two people. No account, payment or commitment needed to start the conversation.</p><a className="k-btn" href="/contact?about=weekly#message">Talk to Casey {arrow}</a></div>
     <details id="pricing" className="k-estimate" ref={estimateRef}>
       <summary><span><strong>Estimate your visit</strong><small>Optional, if you’d like to work out the cost first.</small></span><span className="k-estimate-icon" aria-hidden="true"/></summary>
       <div className="k-estimate-content">
     <div className="k-ticket" aria-label="Visit estimate"><h3>Build a visit estimate</h3><p>Choose two to five entrées and how many people you’re feeding. You can add an optional dessert.</p>
       <div className="k-fields"><label>Meals<select aria-label="Meals" value={quote.meals} onChange={e=>updateCount(+e.target.value)}>{seq(MIN_MEALS,MAX_MEALS).map(n=><option disabled={n<entrees} key={n}>{n}</option>)}</select></label><label>People per meal<select aria-label="People per meal" value={people} onChange={e=>setPeople(+e.target.value)}>{seq(MIN_MEAL_PEOPLE,MAX_MEAL_PEOPLE).map(n=><option key={n}>{n}</option>)}</select></label></div>
       {chosen.length>selected.length&&<p className="k-over">More ideas than one visit can fit. Send Casey your full list; the example plan includes the first five entrées and one dessert.</p>}
       {selected.length>0&&<ul className="k-picks" aria-label="Selected dishes">{selected.map(d=><li key={d.id}><span>{d.title}</span><button onClick={()=>toggle(d)} aria-label={'Remove '+d.title+' from ticket'}>×</button></li>)}</ul>}
       <dl className="k-total" aria-live="polite"><div><dt>Chef service</dt><dd>{fee}</dd></div><div><dt>Groceries</dt><dd>At actual cost</dd></div></dl>
       <details><summary>How the price adds up</summary><p>$200 covers two entrées for two people. Each extra entrée is $50. Each extra person is $10 per entrée. The optional dessert doesn’t change the service fee.</p></details>
       <a className="k-btn" href="#booking">Request availability with this quote {arrow}</a><a className="k-detail" href={plan}>{signedIn?"Continue in my account":"Sign in to plan a visit"} {arrow}</a>
     </div>
       <section id="booking" className="k-quote-book" aria-labelledby="k-quote-book-title"><h3 id="k-quote-book-title">Request availability</h3><p>Share your details if you already know what you’d like. We’ll discuss the date and menu before anything is booked.</p>
    {receipt?<div className="k-receipt" ref={receiptRef} tabIndex={-1} role="status"><span className="k-label">Request received</span><h3>Your request is saved.</h3><p>{receipt}</p><p>This isn’t a booking. Casey will follow up about availability before you commit.</p><a className="k-detail" href="#menu">Back to the menu ↑</a></div>:
    <form onSubmit={inquire} className="k-form"><div className="k-form-price"><span>Your inquiry</span><strong>{quote.packageName} · {fee}</strong><small>Service only. Groceries are separate. <a href="#pricing" onClick={openEstimate}>Adjust</a></small></div>
     <div className="k-fields"><label>Your name<input ref={nameRef} required autoComplete="name" name="fullName" maxLength={120}/></label><label>Email<input ref={emailRef} required type="email" autoComplete="email" name="email" maxLength={200}/></label></div>
     <div className="k-fields"><label>Service ZIP code<input required name="zip" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{5}" maxLength={5}/></label><label>Who’s it for?<select name="serviceFor" defaultValue="My household"><option>My household</option><option>A parent or loved one</option><option>A client I care for</option></select></label></div>
     <label>Anything I should know? <small>(optional)</small><textarea name="note" rows={3} maxLength={650} placeholder="A dish you miss, a food allergy, or a question for Casey"/></label>
     <label>Phone <small>(optional)</small><input name="phone" type="tel" autoComplete="tel" maxLength={40}/></label>
     <div className="k-trap" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off"/></div>
     {error&&<p role="alert">{error}</p>}<button disabled={sending} className="k-btn">{sending?"Sending…":"Request availability"} {arrow}</button></form>}
       </section>
       </div>
     </details>
   </section><SiteFooter/>
 </main>
}
