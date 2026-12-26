import { NextResponse } from "next/server";
import { requireStaffRole } from "../../staff-auth";
import { isCrossSiteRequest } from "../../auth-core";
import { createStaff, listStaff, updateStaff } from "../../../db/staff";
import { parseStaffCommand } from "./staff-input";

export const dynamic="force-dynamic";
const forbidden=()=>NextResponse.json({error:"Admin access required"},{status:403});
const noStore={"Cache-Control":"private, no-store"};
export async function GET(){
  if(!await requireStaffRole("admin"))return forbidden();
  return NextResponse.json(await listStaff(),{headers:noStore});
}
export async function POST(request:Request){
  if(isCrossSiteRequest(request))return NextResponse.json({error:"Forbidden"},{status:403});
  const actor=await requireStaffRole("admin");
  if(!actor)return forbidden();
  const parsed=parseStaffCommand(await request.json().catch(()=>null));
  if("error" in parsed)return NextResponse.json({error:parsed.error},{status:400});
  const result=parsed.action==="create"
    ? await createStaff(actor.email,parsed.input)
    : await updateStaff(actor.email,parsed.input,parsed.expectedUpdatedAt);
  if("staff" in result && result.staff)return NextResponse.json(result.staff,{status:parsed.action==="create"?201:200,headers:noStore});
  const error="error" in result?result.error:"stale";
  if(error==="forbidden")return forbidden();
  if(error==="missing")return NextResponse.json({error:"That staff account does not exist. Refresh the roster."},{status:404});
  if(error==="exists")return NextResponse.json({error:"That sign-in email already belongs to a staff account. Open the existing profile instead."},{status:409});
  if(error==="applicant-review")return NextResponse.json({error:"Review the latest chef application first. Applicants need an approved decision before joining the roster, and reviewed classification, credentials, orientation and tax checklist before active chef access."},{status:409});
  if(error==="last-admin")return NextResponse.json({error:"At least one active administrator must remain. Add or activate another administrator first."},{status:409});
  return NextResponse.json({error:"This profile changed. Refresh the roster and review before saving again."},{status:409});
}
