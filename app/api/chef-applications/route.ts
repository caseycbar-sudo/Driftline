import {NextResponse} from "next/server";
import {PUBLIC_CHEF_APPLICATIONS_OPEN} from "../../release-gates";
import {isCrossSiteRequest} from "../../auth-core";
import {parseChefApplication} from "../../chef-application-core";
import {submitChefApplication} from "../../../db/chef-applications";
export const dynamic="force-dynamic";
export async function POST(request:Request){
  const native=(request.headers.get("content-type")||"").split(";")[0]==="application/x-www-form-urlencoded";
  const reply=(body:unknown,status:number)=>{
    if(!native)return NextResponse.json(body,{status,headers:{"cache-control":"no-store"}});
    const success=status===200;
    // No request fields are ever interpolated or redirected into a URL, even before hydration.
    const message=success?"Your application was received for owner review. This is not a job offer or staff account.":"We couldn’t accept the application. Please return to the application form and review your entries.";
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Driftline application</title></head><body><main><h1>${success?"Application received":"Application not received"}</h1><p>${message}</p><a href="/join-the-team">Back to Driftline applications</a></main></body></html>`,{status,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
  };
  if(!PUBLIC_CHEF_APPLICATIONS_OPEN)return reply({error:"Online chef applications are not open."},503);
  if(isCrossSiteRequest(request))return reply({error:"Forbidden."},403);
  try{
    const length=Number(request.headers.get("content-length")||0);
    if(length>8192)return reply({error:"Please use the short application form only."},413);
    const body=await request.text();
    if(body.length>8192)return reply({error:"Please use the short application form only."},413);
    let raw:unknown;
    if(native){
      const fields=new URLSearchParams(body),entries=[...fields.entries()];
      if(new Set(entries.map(([key])=>key)).size!==entries.length)return reply({error:"Please use the form only."},400);
      raw={...Object.fromEntries(entries),consentToContact:fields.get("consentToContact")==="yes"};
    }else raw=JSON.parse(body);
    const parsed=parseChefApplication(raw);
    if(!parsed.ok)return reply({error:parsed.error,field:parsed.field},400);
    const result=await submitChefApplication(parsed.application);
    if(!result.accepted)return reply({error:"We couldn’t accept this application right now. Please try again later."},429);
    // Deliberately identical response for a new or reused submission; no ID or lookup exposed.
    return reply({received:true,message:"Your application was received for owner review. This is not a job offer or a staff account."},200);
  }catch(error){
    if(error instanceof SyntaxError)return reply({error:"We couldn’t read the application."},400);
    return reply({error:"We couldn’t save the application right now. Please try again."},503);
  }
}
