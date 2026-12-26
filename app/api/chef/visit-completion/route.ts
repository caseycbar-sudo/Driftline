import { NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { savePantry } from "../../../../db/pantry";
import { requireStaffRole } from "../../../staff-auth";
import { isCrossSiteRequest } from "../../../auth-core";
import { getEvent } from "../../../../db/schedule";
import { completeVisitWithEvidence, completionEvidence } from "../../../../db/visits";
import { alertOwnerNotCharged, chargeCompletedVisit } from "../../../billing";
import { MAX_GROCERY_CENTS, parseMoneyCents } from "../../../billing-core";
import { oregonToday } from "../../../oregon-time";
import { visitNoteWith, visitPhotoProblem } from "../../../visit-photo-core";
import { matchesVisitImage } from "../../../visit-upload-core";

export const dynamic = "force-dynamic";
const MAX_FILE = 8 * 1024 * 1024,
  allowed = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

/**
 * The chef finishes a visit: cleanup checklist, dish photos, one clean-kitchen
 * photo, and for meal prep the grocery receipt. Then the customer's saved card
 * is charged (package + groceries) when they have autopay set up.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (isCrossSiteRequest(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const user = await requireStaffRole("chef");
  if (!user) return NextResponse.json({ error: "Chef access required" }, { status: 403 });
  if (!form) return NextResponse.json({ error: "Nothing was sent. Try again." }, { status: 400 });

  const eventId = Number(form.get("scheduleEventId")),
    event = Number.isInteger(eventId) && eventId > 0 ? await getEvent(eventId) : null;
  if (!event || event.chefEmail.toLowerCase() !== user.email.toLowerCase())
    return NextResponse.json({ error: "This visit is not assigned to you" }, { status: 403 });
  const alreadySaved = () => NextResponse.json({ok:true,status:"completed",alreadyCompleted:true,billing:{outcome:"already",message:"Visit already saved. Casey can review the billing record; no additional charge was attempted."}});
  if (event.status === "completed") {
    const evidence=await completionEvidence(eventId).catch(()=>null);
    if(evidence?.completion&&String(evidence.completion.chef_email).toLowerCase()===user.email.toLowerCase()&&String(evidence.completion.customer_email).toLowerCase()===event.customerEmail.toLowerCase())return alreadySaved();
    return NextResponse.json({error:"This visit was marked completed but its completion evidence could not be verified. Ask Casey to review; do not submit again."},{status:409});
  }
  if (form.get("visitVersion") !== event.updatedAt) return NextResponse.json({ error: "This visit changed. Refresh and review the current booking before finishing." }, { status: 409 });
  if (event.status === "cancelled") return NextResponse.json({ error: "This visit was cancelled." }, { status: 409 });
  // Finishing a visit charges the customer, so it has to be a visit the chef took and whose day has come.
  if (event.chefResponse !== "accepted")
    return NextResponse.json({ error: "Accept this visit before finishing it." }, { status: 409 });
  if (event.status !== "in-progress") return NextResponse.json({error:"Start this assigned visit before completing it."},{status:409});
  if (event.serviceDate > oregonToday()) return NextResponse.json({ error: "This visit is on a later day. Finish it on the day of the visit." }, { status: 409 });

  const checks = ["countersClean", "sinkClean", "trashHandled", "appliancesOff"] as const;
  if (checks.some((key) => form.get(key) !== "true")) return NextResponse.json({ error: "Complete every cleanup confirmation" }, { status: 400 });

  const files = (name: string) => form.getAll(name).filter((v): v is File => v instanceof File && v.size > 0);
  // The customer can ask for no photos in their home. Then none are taken or kept.
  const noPhotos = form.get("noPhotos") === "true";
  const dishFiles = noPhotos ? [] : files("dishPhotos"),
    kitchenFiles = noPhotos ? [] : files("kitchenPhotos"),
    receiptFiles = files("receiptPhoto");
  const photoProblem = visitPhotoProblem(noPhotos, dishFiles.length, kitchenFiles.length);
  if (photoProblem) return NextResponse.json({ error: photoProblem }, { status: 400 });

  // Meal prep: the chef buys the groceries, so the receipt total is required (0 if the customer supplied them).
  let groceryCents = 0;
  if (event.serviceType === "meal_prep") {
    if (form.get("labeled") !== "true") return NextResponse.json({error:"Confirm every container is labeled before completion."},{status:400});
    const parsed = parseMoneyCents(String(form.get("groceryTotal") ?? ""));
    groceryCents = parsed ?? 0;
    if (parsed === null || groceryCents > MAX_GROCERY_CENTS)
      return NextResponse.json({ error: "Enter the grocery receipt total (0 if the customer supplied everything)." }, { status: 400 });
    if (groceryCents > 0 && receiptFiles.length !== 1)
      return NextResponse.json({ error: "Add a photo of the grocery receipt." }, { status: 400 });
    if(groceryCents===0&&receiptFiles.length>0)return NextResponse.json({error:"A zero grocery total cannot have a receipt photo. Remove the photo or enter the actual receipt total."},{status:400});
  } else if(receiptFiles.length>0) return NextResponse.json({error:"Receipt uploads are only supported for meal-prep visits."},{status:400});
  const all = [...dishFiles, ...kitchenFiles, ...receiptFiles];
  if (all.some((file) => file.size > MAX_FILE || !allowed.has(file.type)))
    return NextResponse.json({ error: "Photos must be JPEG, PNG, WebP, HEIC, or HEIF and no larger than 8 MB" }, { status: 400 });

  if(all.reduce((total,file)=>total+file.size,0)>32*1024*1024)return NextResponse.json({error:"Combined photos must be 32 MB or smaller. Retake or reduce the photos."},{status:400});
  if((await Promise.all(all.map(matchesVisitImage))).some(v=>!v))return NextResponse.json({error:"One of the uploaded files is not a supported image. Retake or choose a valid image."},{status:400});

  const bucket = (env as unknown as { BUCKET: R2Bucket }).BUCKET;
  if (!bucket&&all.length) return NextResponse.json({ error: "Photo storage unavailable" }, { status: 503 });

  const stored: { photoType: string; dishTitle: string; objectKey: string; contentType: string }[] = [];
  let receiptKey = "";
  const attemptedKeys:string[]=[];
  const put = async (file: File, prefix: string) => {
    const extension = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "jpg";
    const key = `${prefix}/${eventId}/${crypto.randomUUID()}.${extension}`;
    attemptedKeys.push(key);
    await bucket.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    return key;
  };
  const cleanup = (keep=new Set<string>()) => Promise.all(attemptedKeys.filter(key=>!keep.has(key)).map(key=>bucket.delete(key))).catch(() => {});
  try {
    for (const file of dishFiles)
      stored.push({ photoType: "dish", dishTitle: String(form.get("dishTitle") || "").slice(0, 160), objectKey: await put(file, "visits"), contentType: file.type });
    for (const file of kitchenFiles) stored.push({ photoType: "kitchen", dishTitle: "", objectKey: await put(file, "visits"), contentType: file.type });
    if (receiptFiles[0]) receiptKey = await put(receiptFiles[0], "receipts");
  } catch (error) {
    await cleanup();
    console.error("[completion] photo upload failed",error);
    return NextResponse.json({error:"Photo upload did not finish. No visit or billing change was made; try again."},{status:503});
  }

  // One D1 transaction claims completion, evidence, receipt and job time together.
  // On uncertain transport errors, never delete objects until database readback proves they are unreferenced.
  const completionInput={scheduleEventId:eventId,customerEmail:event.customerEmail,chefEmail:user.email,expectedUpdatedAt:event.updatedAt,groceries:event.serviceType==="meal_prep"?{cents:groceryCents,receiptKey}:null,labelsConfirmed:event.serviceType==="meal_prep"&&form.get("labeled")==="true",notes:visitNoteWith(String(form.get("notes")||""),noPhotos),photos:stored};
  let claimed:Awaited<ReturnType<typeof completeVisitWithEvidence>>=null;
  try{claimed=await completeVisitWithEvidence(completionInput)}catch(error){
    console.error("[completion] database outcome uncertain",error);
    const evidence=await completionEvidence(eventId).catch(()=>null);
    if(!evidence)return NextResponse.json({error:"Unable to verify whether completion was saved. Refresh the visit and ask Casey before trying again. Photos were retained for recovery."},{status:503});
    // A lost transport response can still commit later. Only delete when a terminal event makes a later guarded WRITE impossible.
    if(["completed","cancelled"].includes(evidence.event?.status??""))await cleanup(evidence.keys);
    if(evidence.event?.status==="completed"&&evidence.completion&&String(evidence.completion.chef_email).toLowerCase()===user.email.toLowerCase()&&String(evidence.completion.customer_email).toLowerCase()===event.customerEmail.toLowerCase())return alreadySaved();
    return NextResponse.json({error:"Completion did not finish. Refresh the visit before trying again; no new billing was attempted."},{status:503});
  }
  if(!claimed){
    const evidence=await completionEvidence(eventId).catch(()=>null);
    if(!evidence)return NextResponse.json({error:"Unable to verify the visit. Refresh and ask Casey before trying again; no new billing was attempted."},{status:503});
    await cleanup(evidence.keys);
    if(evidence.event?.status==="completed"&&evidence.completion&&String(evidence.completion.chef_email).toLowerCase()===user.email.toLowerCase()&&String(evidence.completion.customer_email).toLowerCase()===event.customerEmail.toLowerCase())return alreadySaved();
    return NextResponse.json({error:"This visit changed while you were finishing. Refresh and try again."},{status:409});
  }

  // What the chef says is still in the kitchen, so the next shopping list skips it.
  if (event.customerEmail) {
    try {
      const raw = JSON.parse(String(form.get("leftovers") || "[]")) as { itemKey?: string; name?: string }[];
      const items = (Array.isArray(raw) ? raw : []).map((i) => ({ itemKey: String(i.itemKey ?? ""), name: String(i.name ?? "") })).filter((i) => i.itemKey && i.name);
      await savePantry(event.customerEmail, items);
    } catch (error) {
      console.error("[pantry] could not save leftovers", error);
    }
  }

  // Charging never blocks the chef: a failed or skipped charge shows up in Casey's Billing tab.
  const billing = await chargeCompletedVisit(eventId).catch((error) => {
    console.error("[billing] charge after completion failed", error);
    return { outcome: "error" as const, message: "Casey will handle billing for this visit." };
  });
  // Cases that stay uncharged without any other email: tell the owner now. A held charge already emailed.
  if (billing.outcome === "awaiting-card" || billing.outcome === "not-autopay" || (billing.outcome === "error" && !("ownerAlertAttempted" in billing && billing.ownerAlertAttempted))) {
    await alertOwnerNotCharged(eventId, billing.message).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, status: "completed", billing });
}
