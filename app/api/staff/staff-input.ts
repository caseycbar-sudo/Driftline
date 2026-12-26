import { normalizeEmail } from "../../auth-core";
import type { StaffRole, StaffProfile } from "../../../db/staff";

export type StaffWrite = {
  email:string; fullName:string; role:StaffRole; status:StaffProfile["status"];
  phone?:string; jobTitle?:string; hireDate?:string; emergencyContact?:string;
  foodHandlerExpires?:string; foodManagerExpires?:string; adminNotes?:string;
};
export type StaffCommand = { action:"create"; input:StaffWrite } | { action:"update"; input:StaffWrite; expectedUpdatedAt:string };

const fields = {phone:40,jobTitle:80,hireDate:10,emergencyContact:200,foodHandlerExpires:10,foodManagerExpires:10,adminNotes:2000} as const;

export function parseStaffCommand(raw:unknown): StaffCommand | {error:string} {
  if (!raw || typeof raw!=="object" || Array.isArray(raw)) return {error:"We couldn't read that. Try again."};
  const body=raw as Record<string,unknown>;
  if(body.action!=="create"&&body.action!=="update")return {error:"Choose whether to add a new staff account or edit an existing one."};
  const email=typeof body.email==="string"?normalizeEmail(body.email):null;
  const fullName=typeof body.fullName==="string"?body.fullName.trim():"";
  if(!email||!fullName||fullName.length>100)return {error:"Enter a valid sign-in email and full name (100 characters maximum)."};
  if(body.role!=="chef"&&body.role!=="admin")return {error:"Choose an explicit staff role."};
  if(body.status!=="active"&&body.status!=="invited"&&body.status!=="suspended")return {error:"Choose an explicit access status."};
  const input:StaffWrite={email,fullName,role:body.role,status:body.status};
  for(const [key,limit] of Object.entries(fields) as [keyof typeof fields,number][]){
    if(body[key]===undefined)continue;
    if(typeof body[key]!=="string"||body[key].trim().length>limit)return {error:`Invalid ${key} value.`};
    // Leave legacy date strings intact when changing access; owner can correct
    // the date through the actual profile date input.
    input[key]=body[key].trim();
  }
  if(body.action==="create")return {action:"create",input};
  if(typeof body.expectedUpdatedAt!=="string"||!body.expectedUpdatedAt||!Number.isFinite(Date.parse(body.expectedUpdatedAt)))return {error:"Refresh this staff profile before editing it."};
  return {action:"update",input,expectedUpdatedAt:body.expectedUpdatedAt};
}
