import {env} from "cloudflare:workers";
import {reviewProblem,type ChefApplicationInput,type ChefReview,type ChefReviewInput} from "../app/chef-application-core";
export type ChefApplication = ChefApplicationInput & ChefReview & {id:number;reviewedBy:string;reviewedAt:string;classificationReviewedBy:string;classificationReviewedAt:string;taxStatusReviewedBy:string;taxStatusReviewedAt:string;createdAt:string;updatedAt:string};
const database=()=>{if(!env.DB)throw Error("Application database unavailable");return env.DB};
function map(r:Record<string,unknown>):ChefApplication{
  const get=(k:string)=>String(r[k]??"");
  return {id:Number(r.id),fullName:get("full_name"),email:get("email"),phone:get("phone"),town:get("town"),experience:get("experience"),availability:get("availability"),
    status:get("status") as ChefReview["status"],classification:get("classification") as ChefReview["classification"],taxDocumentStatus:get("tax_document_status") as ChefReview["taxDocumentStatus"],credentialsStatus:get("credentials_status") as ChefReview["credentialsStatus"],orientationStatus:get("orientation_status") as ChefReview["orientationStatus"],
    reviewedBy:get("reviewed_by"),reviewedAt:get("reviewed_at"),classificationReviewedBy:get("classification_reviewed_by"),classificationReviewedAt:get("classification_reviewed_at"),taxStatusReviewedBy:get("tax_status_reviewed_by"),taxStatusReviewedAt:get("tax_status_reviewed_at"),createdAt:get("created_at"),updatedAt:get("updated_at")};
}
const values=(a:ChefApplicationInput)=>[a.fullName,a.email,a.phone,a.town,a.experience,a.availability] as const;
export async function submitChefApplication(a:ChefApplicationInput):Promise<{accepted:boolean;created:boolean}>{
  const now=Date.now(),stamp=new Date(now).toISOString(),cutoff=new Date(now-120000).toISOString(),dayAgo=new Date(now-86400000).toISOString();
  const db=database();
  const result=await db.prepare(`INSERT INTO chef_applications(full_name,email,phone,town,experience,availability,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM chef_applications WHERE full_name=? AND email=? AND phone=? AND town=? AND experience=? AND availability=? AND status='pending' AND created_at>=?)
    AND (SELECT count(*) FROM chef_applications WHERE email=? AND created_at>=?)<5`)
    .bind(...values(a),stamp,stamp,...values(a),cutoff,a.email,dayAgo).run();
  if(result.meta.changes===1)return {accepted:true,created:true};
  const duplicate=await db.prepare("SELECT id FROM chef_applications WHERE full_name=? AND email=? AND phone=? AND town=? AND experience=? AND availability=? AND status='pending' AND created_at>=? LIMIT 1").bind(...values(a),cutoff).first<{id:number}>();
  return {accepted:Boolean(duplicate),created:false};
}
export async function listChefApplications(){
  const result=await database().prepare("SELECT * FROM chef_applications ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 200").bind().all<Record<string,unknown>>();
  return result.results.map(map);
}
export async function getChefApplication(id:number){
  const row=await database().prepare("SELECT * FROM chef_applications WHERE id=?").bind(id).first<Record<string,unknown>>();return row?map(row):null;
}
export async function saveChefReview(id:number,review:ChefReviewInput,adminEmail:string):Promise<{ok:true;application:ChefApplication}|{ok:false;error:string;status:number}>{
  const old=await getChefApplication(id);
  if(!old)return {ok:false,error:"Application not found.",status:404};
  if(old.updatedAt!==review.expectedUpdatedAt)return {ok:false,error:"The application changed. Refresh before saving.",status:409};
  const problem=reviewProblem(old,review);if(problem)return {ok:false,error:problem,status:400};
  const stamp=new Date(Math.max(Date.now(),Date.parse(old.updatedAt)+1)).toISOString(),who=adminEmail.toLowerCase();
  const changedDecision=old.status!==review.status,changedClassification=old.classification!==review.classification,changedTax=old.taxDocumentStatus!==review.taxDocumentStatus;
  const result=await database().prepare(`UPDATE chef_applications SET status=?,classification=?,tax_document_status=?,credentials_status=?,orientation_status=?,
    reviewed_by=?,reviewed_at=?,classification_reviewed_by=?,classification_reviewed_at=?,tax_status_reviewed_by=?,tax_status_reviewed_at=?,updated_at=? WHERE id=? AND updated_at=? AND EXISTS(SELECT 1 FROM staff_profiles WHERE email=? AND role='admin' AND status='active')`)
    .bind(review.status,review.classification,review.taxDocumentStatus,review.credentialsStatus,review.orientationStatus,
      changedDecision?who:old.reviewedBy,changedDecision?stamp:old.reviewedAt,changedClassification?who:old.classificationReviewedBy,changedClassification?stamp:old.classificationReviewedAt,
      changedTax?who:old.taxStatusReviewedBy,changedTax?stamp:old.taxStatusReviewedAt,stamp,id,old.updatedAt,who).run();
  if(result.meta.changes!==1){
    const actor=await database().prepare("SELECT email FROM staff_profiles WHERE email=? AND role='admin' AND status='active'").bind(who).first();
    if(!actor)return {ok:false,error:"Owner access required.",status:403};
    return {ok:false,error:"The application changed. Refresh before saving.",status:409};}
  const application=await getChefApplication(id);
  return application?{ok:true,application}:{ok:false,error:"Application not found.",status:404};
}
