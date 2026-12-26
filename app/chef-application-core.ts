export const APPLICATION_STATUSES = ["pending","approved","declined"] as const;
export const CLASSIFICATIONS = ["unreviewed","employee","contractor"] as const;
export const TAX_DOCUMENT_STATUSES = ["not_reviewed","secure_collection_needed","verified_externally","not_applicable_reviewed"] as const;
export const CREDENTIAL_STATUSES = ["not_reviewed","follow_up","verified_externally"] as const;
export const ORIENTATION_STATUSES = ["not_started","planned","completed"] as const;
export type ApplicationStatus = typeof APPLICATION_STATUSES[number];
export type Classification = typeof CLASSIFICATIONS[number];
export type TaxDocumentStatus = typeof TAX_DOCUMENT_STATUSES[number];
export type CredentialStatus = typeof CREDENTIAL_STATUSES[number];
export type OrientationStatus = typeof ORIENTATION_STATUSES[number];
export type ChefApplicationInput = {fullName:string;email:string;phone:string;town:string;experience:string;availability:string};
export type ChefReview = {status:ApplicationStatus;classification:Classification;taxDocumentStatus:TaxDocumentStatus;credentialsStatus:CredentialStatus;orientationStatus:OrientationStatus};
export type ChefReviewInput = ChefReview & {expectedUpdatedAt:string;confirmDecision:boolean;confirmClassification:boolean;confirmTaxStatus:boolean};
type ErrorResult = {ok:false;error:string;field?:string};
const fail=(error:string,field?:string):ErrorResult=>({ok:false,error,field});
const validObject=(raw:unknown):raw is Record<string,unknown>=>Boolean(raw&&typeof raw==="object"&&!Array.isArray(raw));
const sensitive=(s:string)=>/\b\d{3}[- ]\d{2}[- ]\d{4}\b|\b\d{2}[- ]\d{7}\b|\b\d{9}\b|https?:\/\/|www\./i.test(s);
const text=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").replace(/\r\n/g,"\n").trim();

export function parseChefApplication(raw:unknown):{ok:true;application:ChefApplicationInput}|ErrorResult{
  if(!validObject(raw))return fail("Please complete the application.");
  const fields={fullName:100,email:200,phone:40,town:100,experience:900,availability:500} as const;
  if(Object.keys(raw).some(key=>!Object.hasOwn(fields,key)&&key!=="consentToContact"))return fail("Please use only the application fields. Do not submit identity or tax documents.");
  const result={} as ChefApplicationInput;
  for(const name of Object.keys(fields) as (keyof ChefApplicationInput)[]){
    const value=raw[name]??"";
    if(typeof value!=="string"||value.length>fields[name])return fail("Please shorten this field.",name);
    result[name]=text(value);
  }
  result.email=result.email.toLowerCase();
  if(result.fullName.length<2)return fail("Enter your name.","fullName");
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(result.email))return fail("Enter a valid email address.","email");
  if(result.phone&&(!/^[+()\d. -]+$/.test(result.phone)||result.phone.replace(/\D/g,"").length<10||result.phone.replace(/\D/g,"").length>15||sensitive(result.phone)))return fail("Enter a phone number with area code, or leave it blank.","phone");
  for(const field of ["fullName","town","experience","availability"] as const)if(sensitive(result[field])||/[<>]/.test(result[field]))return fail("Please remove markup, document links or identification numbers. We do not collect tax or identity documents here.",field);
  if(result.town.length<2)return fail("Enter the town where you work or live.","town");
  if(result.experience.length<10)return fail("Tell us briefly about your cooking experience.","experience");
  if(result.availability.length<2)return fail("Let us know what days or times you can work.","availability");
  if(raw.consentToContact!==true)return fail("Please confirm that Driftline may contact you about this application.","consentToContact");
  return {ok:true,application:result};
}

export function parseChefReview(raw:unknown):{ok:true;review:ChefReviewInput}|ErrorResult{
  if(!validObject(raw))return fail("Choose a valid review.");
  const keys=["id","expectedUpdatedAt","status","classification","taxDocumentStatus","credentialsStatus","orientationStatus","confirmDecision","confirmClassification","confirmTaxStatus"];
  if(Object.keys(raw).some(key=>!keys.includes(key)))return fail("Only review checklist statuses are accepted. Do not enter tax, financial or identification details.");
  if(typeof raw.expectedUpdatedAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.expectedUpdatedAt))return fail("Refresh the application before saving.");
  const status=APPLICATION_STATUSES.find(s=>s===raw.status),classification=CLASSIFICATIONS.find(s=>s===raw.classification),taxDocumentStatus=TAX_DOCUMENT_STATUSES.find(s=>s===raw.taxDocumentStatus),credentialsStatus=CREDENTIAL_STATUSES.find(s=>s===raw.credentialsStatus),orientationStatus=ORIENTATION_STATUSES.find(s=>s===raw.orientationStatus);
  if(!status||!classification||!taxDocumentStatus||!credentialsStatus||!orientationStatus)return fail("Choose a valid checklist status.");
  return {ok:true,review:{status,classification,taxDocumentStatus,credentialsStatus,orientationStatus,expectedUpdatedAt:raw.expectedUpdatedAt,confirmDecision:raw.confirmDecision===true,confirmClassification:raw.confirmClassification===true,confirmTaxStatus:raw.confirmTaxStatus===true}};
}

/** No automated hiring or classification decision. A change requires explicit owner confirmation. */
export function reviewProblem(current:ChefReview,review:ChefReviewInput):string|null{
  if(current.status!==review.status&&!review.confirmDecision)return "Confirm the application decision before saving.";
  if(current.classification!==review.classification&&!review.confirmClassification)return "Confirm that you reviewed the classification with appropriate professional guidance.";
  if(current.taxDocumentStatus!==review.taxDocumentStatus&&!review.confirmTaxStatus)return "Confirm that you checked the tax-document status outside this application.";
  return null;
}
