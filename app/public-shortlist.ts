"use client";
import {useSyncExternalStore} from "react";
import type {CookbookSide} from "./cookbook/recipes";
export type FoodIdea = {id:number; title:string; side:CookbookSide; category:string};
const KEY = "driftline:food-ideas:v2";
const CHANGE = "driftline:food-ideas-changed";
export const MAX_IDEAS=12;
let fallback="[]";
function snapshot(){try{return sessionStorage.getItem(KEY)??"[]"}catch{return fallback}}
function subscribe(fn:()=>void){
  window.addEventListener(CHANGE,fn);window.addEventListener("pageshow",fn);window.addEventListener("storage",fn);
  return ()=>{window.removeEventListener(CHANGE,fn);window.removeEventListener("pageshow",fn);window.removeEventListener("storage",fn)};
}
function decode(raw:string):FoodIdea[]{
 try {const x=JSON.parse(raw);if(Array.isArray(x))return x.filter((d):d is FoodIdea=>d && Number.isInteger(d.id)&&typeof d.title==="string"&&typeof d.category==="string"&&["meal-prep","private-chef"].includes(d.side)).slice(0,MAX_IDEAS)}catch{}
 return [];
}
export const readFoodIdeas=()=>decode(snapshot());
export function useFoodIdeas():FoodIdea[]{return decode(useSyncExternalStore(subscribe,snapshot,()=>"[]"))}
export function toggleFoodIdea(d:FoodIdea):"added"|"removed"|"full" {
 const all=readFoodIdeas();const exists=all.some(x=>x.id===d.id);
 if(!exists && all.length>=MAX_IDEAS)return "full";
 const next=exists?all.filter(x=>x.id!==d.id):[...all,d];
 fallback=JSON.stringify(next);try{sessionStorage.setItem(KEY,fallback)}catch{}
 window.dispatchEvent(new Event(CHANGE));return exists?"removed":"added";
}
export function foodIdeasDetails(ideas:FoodIdea[]){
 return ["meal-prep","private-chef"].flatMap(side=>{
  const picks=ideas.filter(d=>d.side===side);
  return picks.length?[(side==="meal-prep"?"Weeknight food ideas: ":"Dinner food ideas: ")+picks.map(d=>d.title).join("; ")]:[];
 }).join("\n");
}
