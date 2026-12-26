import {env} from "cloudflare:workers";
import type {StaffWrite} from "../app/api/staff/staff-input";

export type StaffRole="admin"|"chef";
export type StaffProfile={email:string;fullName:string;role:StaffRole;status:"active"|"invited"|"suspended";phone:string;jobTitle:string;hireDate:string;emergencyContact:string;foodHandlerExpires:string;foodManagerExpires:string;adminNotes:string;createdAt:string;updatedAt:string};
function database(){if(!env.DB)throw new Error("Staff database unavailable");return env.DB}
function map(row:Record<string,unknown>):StaffProfile{return{email:String(row.email),fullName:String(row.full_name),role:String(row.role) as StaffRole,status:String(row.status) as StaffProfile["status"],phone:String(row.phone||""),jobTitle:String(row.job_title||"Chef"),hireDate:String(row.hire_date||""),emergencyContact:String(row.emergency_contact||""),foodHandlerExpires:String(row.food_handler_expires||""),foodManagerExpires:String(row.food_manager_expires||""),adminNotes:String(row.admin_notes||""),createdAt:String(row.created_at),updatedAt:String(row.updated_at)}}
export async function getStaff(email:string){const row=await database().prepare("SELECT * FROM staff_profiles WHERE email=?").bind(email.toLowerCase()).first<Record<string,unknown>>();return row?map(row):null}
/** Only an active row counts as staff. Invited or suspended is not access. */
export async function getActiveStaff(email:string){const staff=await getStaff(email);return staff&&staff.status==="active"?staff:null}

/**
 * The configured email permitted to claim the first admin seat, from the
 * BOOTSTRAP_ADMIN_EMAIL worker variable. Empty when unset, which disables
 * bootstrapping entirely.
 */
function bootstrapAdminEmail(){const value=(env as unknown as {BOOTSTRAP_ADMIN_EMAIL?:string}).BOOTSTRAP_ADMIN_EMAIL;return typeof value==="string"?value.trim().toLowerCase():""}

/**
 * Claim the first admin seat on an empty staff table.
 *
 * Requires BOTH an empty staff_profiles table AND an exact match against
 * BOOTSTRAP_ADMIN_EMAIL. Without that variable set, no identity can bootstrap
 * itself into an admin seat, which is the point: signing in is not a claim to
 * administer the site.
 */
export async function bootstrapFirstAdmin(email:string,displayName:string){
  const permitted=bootstrapAdminEmail();
  if(!permitted||permitted!==email.trim().toLowerCase())return null;
  const now=new Date().toISOString();
  const result=await database().prepare("INSERT INTO staff_profiles (email,full_name,role,status,created_at,updated_at) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM staff_profiles) ON CONFLICT(email) DO NOTHING").bind(email.toLowerCase(),displayName,"admin","active",now,now).run();
  return result.meta.changes===1?getStaff(email):getActiveStaff(email);
}

/** Active staff for this identity, or the configured first-admin bootstrap. */
export async function resolveStaff(email:string,displayName:string){const active=await getActiveStaff(email);if(active)return active;return bootstrapFirstAdmin(email,displayName)}
export async function listStaff(){const result=await database().prepare("SELECT * FROM staff_profiles ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, full_name COLLATE NOCASE").all<Record<string,unknown>>();return result.results.map(map)}
/**
 * A matching latest application is not an active staff account. New applicant
 * roster entries are chef-only and require an explicit approved decision.
 * Activation additionally requires owner-reviewed onboarding. Manual hires
 * with no application are still permitted through the explicit owner flow.
 *
 * This fragment is evaluated INSIDE the guarded roster SQL statement so a
 * concurrent decision/checklist edit cannot race an activation.
 */
const applicantGate=`(
  NOT EXISTS (SELECT 1 FROM chef_applications WHERE email=?)
  OR (?='chef' AND EXISTS (
    SELECT 1 FROM chef_applications a
    WHERE a.id=(SELECT id FROM chef_applications WHERE email=? ORDER BY created_at DESC,id DESC LIMIT 1)
      AND a.status='approved' AND a.reviewed_by<>'' AND a.reviewed_at<>''
      AND (?<>'active' OR (
        a.classification IN ('employee','contractor')
        AND a.classification_reviewed_by<>'' AND a.classification_reviewed_at<>''
        AND a.credentials_status='verified_externally'
        AND a.orientation_status='completed'
        AND a.tax_document_status IN ('verified_externally','not_applicable_reviewed')
        AND a.tax_status_reviewed_by<>'' AND a.tax_status_reviewed_at<>''
      ))
  ))
)`;
const applicantArgs=(input:StaffWrite)=>[input.email.toLowerCase(),input.role,input.email.toLowerCase(),input.status] as const;

/** Explicit create, never upsert or reactivate an existing account. The actor
 * must still be an active admin when the SQL statement executes. */
export async function createStaff(actorEmail:string,input:StaffWrite) {
  const now=new Date().toISOString(),email=input.email.toLowerCase();
  const result=await database().prepare(`INSERT INTO staff_profiles
    (email,full_name,role,status,phone,job_title,hire_date,emergency_contact,food_handler_expires,food_manager_expires,admin_notes,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM staff_profiles WHERE email=? AND role='admin' AND status='active')
      AND ${applicantGate}
    ON CONFLICT(email) DO NOTHING`).bind(email,input.fullName,input.role,input.status,input.phone??"",input.jobTitle||"Chef",input.hireDate??"",input.emergencyContact??"",input.foodHandlerExpires??"",input.foodManagerExpires??"",input.adminNotes??"",now,now,actorEmail.toLowerCase(),...applicantArgs(input)).run();
  if(result.meta.changes===1)return {staff:await getStaff(email)} as const;
  if((await getActiveStaff(actorEmail))?.role!=="admin")return {error:"forbidden"} as const;
  if(await getStaff(email))return {error:"exists"} as const;
  return {error:"applicant-review"} as const;
}

/** One atomic guarded update: CAS version, immutable identity, current actor
 * privilege and at least one other active administrator before demoting or
 * suspending an active admin. Concurrent edits cannot remove both admins. */
export async function updateStaff(actorEmail:string,input:StaffWrite,expectedUpdatedAt:string) {
  const email=input.email.toLowerCase(),now=new Date(Math.max(Date.now(),Date.parse(expectedUpdatedAt)+1)).toISOString();
  const result=await database().prepare(`UPDATE staff_profiles SET
    full_name=?,role=?,status=?,phone=COALESCE(?,phone),job_title=COALESCE(?,job_title),
    hire_date=COALESCE(?,hire_date),emergency_contact=COALESCE(?,emergency_contact),
    food_handler_expires=COALESCE(?,food_handler_expires),food_manager_expires=COALESCE(?,food_manager_expires),
    admin_notes=COALESCE(?,admin_notes),updated_at=?
    WHERE email=? AND updated_at=?
      AND EXISTS(SELECT 1 FROM staff_profiles actor WHERE actor.email=? AND actor.role='admin' AND actor.status='active')
      AND (role<>'admin' OR status<>'active' OR (?='admin' AND ?='active')
           OR EXISTS(SELECT 1 FROM staff_profiles other WHERE other.email<>? AND other.role='admin' AND other.status='active'))
      AND (status='active' OR ?<>'active' OR ${applicantGate})`)
    .bind(input.fullName,input.role,input.status,input.phone??null,input.jobTitle??null,input.hireDate??null,input.emergencyContact??null,input.foodHandlerExpires??null,input.foodManagerExpires??null,input.adminNotes??null,now,email,expectedUpdatedAt,actorEmail.toLowerCase(),input.role,input.status,email,input.status,...applicantArgs(input)).run();
  if(result.meta.changes===1)return {staff:await getStaff(email)} as const;
  if((await getActiveStaff(actorEmail))?.role!=="admin")return {error:"forbidden"} as const;
  const existing=await getStaff(email);
  if(!existing)return {error:"missing"} as const;
  if(existing.updatedAt!==expectedUpdatedAt)return {error:"stale"} as const;
  if(existing.role==="admin"&&existing.status==="active"&&(input.role!=="admin"||input.status!=="active"))return {error:"last-admin"} as const;
  return {error:"applicant-review"} as const;
}
