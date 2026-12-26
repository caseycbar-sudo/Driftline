import { NextResponse } from "next/server";
import { requireStaffRole } from "../../../staff-auth";
import { isCrossSiteRequest } from "../../../auth-core";
import { ledgerCsv,ledgerRange } from "../../../accounting-core";
import { accountingMockStatuses, localAccountingMockEnabled, readAccountingLedger, syncAccountingMock } from "../../../../db/accounting";

export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers});
const denied=()=>reply({error:"Owner access required."},403);
export async function GET(request:Request){
 if(!await requireStaffRole("admin"))return denied();
 const url=new URL(request.url);
 const range=ledgerRange(url.searchParams.get("from"),url.searchParams.get("to"));
 if(!range)return reply({error:"Choose valid dates no more than one year apart."},400);
 try{
  const ledger=await readAccountingLedger(range),format=url.searchParams.get("format");
  if(format==="csv")return new Response(ledgerCsv(ledger.rows),{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="driftline-evidence-'+range.from+'-'+range.to+'.csv"'}});
  if(format==="json")return new Response(JSON.stringify(ledger,null,2),{headers:{...headers,"Content-Type":"application/json; charset=utf-8","Content-Disposition":'attachment; filename="driftline-evidence-'+range.from+'-'+range.to+'.json"'}});
  const mockEnabled=localAccountingMockEnabled(request.url);
  return reply({...ledger,mockEnabled,mockStatuses:mockEnabled?await accountingMockStatuses(ledger.rows):[]});
 }catch(e){return reply({error:e instanceof Error&&e.message.startsWith("Too many records")?e.message:"Accounting evidence could not be loaded; no export was created."},503);}
}
export async function POST(request:Request){
 if(!localAccountingMockEnabled(request.url))return reply({error:"The accounting adapter is disabled outside isolated local sandbox review."},403);
 if(isCrossSiteRequest(request)||!await requireStaffRole("admin"))return denied();
 const b=await request.json().catch(()=>null);
 if(!b||!(b.action==="sync"||b.action==="reconcile")||typeof b.sourceId!=="string"||typeof b.fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(b.fingerprint))return reply({error:"Choose an exact evidence snapshot and mock action."},400);
 const range=ledgerRange(b.from,b.to);if(!range)return reply({error:"Invalid date range."},400);
 try{
  const ledger=await readAccountingLedger(range),row=ledger.rows.find(r=>r.sourceId===b.sourceId);
  if(!row||!row.mockEligible||row.environment==="production")return reply({error:"This record is not eligible for mock sync."},409);
  const result=await syncAccountingMock(row,b.fingerprint,b.action);
  return reply(result,result.ok?200:409);
 }catch{return reply({error:"Mock status uncertain; refresh and reconcile before retrying. No external posting was attempted."},503);}
}
