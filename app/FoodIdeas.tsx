"use client";
import {useFoodIdeas,toggleFoodIdea,MAX_IDEAS} from "./public-shortlist";
import "./conversation.css";

export default function FoodIdeas({reviewOnly=false,topic="unsure",compact=false}:{reviewOnly?:boolean;topic?:"weekly"|"dinner"|"unsure";compact?:boolean}){
 const ideas=useFoodIdeas();
 if(reviewOnly&&!ideas.length)return null;
 return <aside className={"food-ideas"+(compact?" is-compact":"")} aria-label="Your food ideas" id={reviewOnly?"included-ideas":"food-ideas"}>
   <details open={reviewOnly||undefined}>
     <summary><span>Your list of food ideas <b>{ideas.length}</b></span><span>{ideas.length?"Review":"How it works"} ↓</span></summary>
     {ideas.length?<ul>{ideas.map(d=><li key={d.id}><span><small>{d.side==="meal-prep"?"Meals for the week":"Private dinner"}</small>{d.title}</span><button type="button" aria-label={"Remove "+d.title+" from food ideas"} onClick={()=>toggleFoodIdea(d)}>×</button></li>)}</ul>:<p>Tap + beside a dish you like. No need to decide on a menu yet.</p>}
     <p>{reviewOnly?"These ideas will be included in your message. Remove anything you don't want to share.":"Your ideas stay in this browser tab. Casey sees them only if you send a request."}</p>
     {ideas.length>=MAX_IDEAS&&<p>You&apos;ve saved {MAX_IDEAS} ideas. Remove one to make room for another.</p>}
   </details>
   {!reviewOnly&&<a className="cv-button" href={"/contact?about="+topic+"#message"}>{ideas.length?"Send my ideas to Casey":"Ask Casey for ideas"} <span aria-hidden="true">↗</span></a>}
 </aside>
}
