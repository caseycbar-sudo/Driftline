import {NextResponse} from "next/server";
import {requireStaffRole} from "../../../staff-auth";
import {isCrossSiteRequest} from "../../../auth-core";
import {parseChefReview} from "../../../chef-application-core";
import {listChefApplications,saveChefReview} from "../../../../db/chef-applications";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"cache-control":"private, no-store"}});
export async function GET(){
  if(!await requireStaffRole("admin"))return reply({error:"Owner access required."},403);
  try{return reply({applications:await listChefApplications()})}catch{return reply({error:"Applications unavailable. Refresh and try again."},503)}
}
export async function PATCH(request:Request){
  if(isCrossSiteRequest(request))return reply({error:"Forbidden."},403);
  const admin=await requireStaffRole("admin");if(!admin)return reply({error:"Owner access required."},403);
  try{
    const raw=await request.text();if(raw.length>4096)return reply({error:"Only checklist review statuses are accepted."},413);
    const body=JSON.parse(raw),id=Number(body?.id);if(!Number.isInteger(id)||id<1)return reply({error:"Choose an application."},400);
    const parsed=parseChefReview(body);if(!parsed.ok)return reply({error:parsed.error},400);
    const result=await saveChefReview(id,parsed.review,admin.email);
    return !result.ok?reply({error:result.error},result.status):reply({application:result.application,message:"Application review saved. No staff account, employment offer or assignment was created."});
  }catch(error){return error instanceof SyntaxError?reply({error:"Invalid review."},400):reply({error:"Couldn’t save the review. Refresh and try again."},503)}
}
