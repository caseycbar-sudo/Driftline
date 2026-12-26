/**
 * Driftline billing rules.
 *
 * - Weekly meal prep: when the chef completes a visit, the customer's saved card
 *   is charged the package price plus the grocery receipt, if they've agreed to
 *   autopay. Otherwise the charge waits (status "pending") and runs as soon as
 *   they save a card, or Casey sends a pay link instead. A grocery total above
 *   GROCERY_REVIEW_CENTS waits (status "review") for Casey to approve it.
 * - Private dinners and catering: Casey sends a Square pay link for the amount
 *   in his proposal; it's marked paid when Square tells us (webhook) or when he
 *   taps "Check payment".
 */
import { env } from "cloudflare:workers";
import { getEvent } from "../db/schedule";
import { getCookbook } from "../db/cookbook";
import { validateMealPrepVisit } from "./meal-prep-visit";
import {
  claimPayment,
  claimPaymentNotice,
  finishPaymentNotice,
  createPayLinkRow,
  getBillingProfile,
  getPayment,
  getVisitCharge,
  listPaymentsForEvent,
  listPendingVisitCharges,
  setBillingEnvironment,
  updatePayment,
  upsertVisitCharge,
  type BillingProfile,
  type PaymentRow,
} from "../db/payments";
import { dollars } from "./pricing-core";
import { bookedMealPrepCharge, GROCERY_REVIEW_CENTS, LIVE_SQUARE_PAYMENT, nextVisitChargeKey, matchesVisitCharge, squareMoneyMatches, verifiedSquareCharge, verifiedSquareOrderPayment } from "./billing-core";
import {
  chargeCard,
  createPaymentLink,
  deletePaymentLink,
  findPaymentsByReference,
  retrieveCard,
  retrieveCustomer,
  retrieveOrder,
  retrievePayment,
  squareConfig,
  type SquarePayment,
} from "./square";
import { escapeHtml, ownerEmails, publicSiteUrl, sendEmail } from "./notify";
import { prettyVisitDate } from "./visit-emails";

export type ChargeOutcome =
  | { outcome: "paid"; amountCents: number; message: string }
  | { outcome: "failed"; message: string }
  | { outcome: "awaiting-card"; message: string }
  | { outcome: "not-autopay"; message: string }
  | { outcome: "already"; message: string }
  | { outcome: "held"; message: string }
  | { outcome: "error"; message: string; ownerAlertAttempted?:boolean };

/**
 * The customer's billing profile, but only when its Square customer and card
 * belong to the Square in use. Ids made in sandbox mean nothing in production
 * (and the reverse), so a profile from the other environment counts as no card.
 * Profiles saved before the environment was recorded are checked with Square
 * once and then stamped.
 */
export async function billingProfileFor(email: string): Promise<BillingProfile | null> {
  const profile = await getBillingProfile(email);
  const config = squareConfig();
  if (!profile || !config) return profile;
  if (profile.environment === config.environment) return profile;
  if (profile.environment) return null;
  const known = profile.cardId
    ? await retrieveCard(profile.cardId).then((r) => r.ok && r.data.card.enabled !== false)
    : await retrieveCustomer(profile.squareCustomerId).then((r) => r.ok);
  if (!known) return null;
  await setBillingEnvironment(profile.email, config.environment);
  return { ...profile, environment: config.environment };
}

/** Hide rows recorded against the other Square (test charges after go-live, or the reverse). */
export function forCurrentSquare<T extends { environment: string }>(rows: T[]): T[] {
  const environment = squareConfig()?.environment;
  return environment ? rows.filter((r) => !r.environment || r.environment === environment) : rows;
}

/** A positive grocery amount needs an actual stored receipt object, not only a number or a stale key. */
async function receiptPresent(event:{groceryCents:number;receiptKey:string}){
  if(event.groceryCents===0)return true;
  if(!event.receiptKey)return false;
  const bucket=(env as unknown as {BUCKET?:R2Bucket}).BUCKET;
  if(!bucket)return false;
  try{const object=await bucket.head(event.receiptKey);return Boolean(object&&object.size>0&&["image/jpeg","image/png","image/webp","image/heic","image/heif"].includes(object.httpMetadata?.contentType??""))}catch{return false}
}
const RECEIPT_REQUIRED="Actual grocery receipt is missing or unavailable. Casey must verify it before billing. No new charge was attempted.";
function safeProviderUrl(raw:string|undefined){if(!raw)return "";try{const u=new URL(raw);if(u.username||u.password)return "";if(u.protocol==="https:")return u.href;const config=squareConfig(),base=config?new URL(config.base):null;return config?.environment==="sandbox"&&base?.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(base.hostname)&&u.origin===base.origin?u.href:""}catch{return ""}}
const PROVIDER_MISMATCH="Square returned payment details that do not match the exact recorded charge. Owner reconciliation required; do not issue another charge.";
function matchesProviderCharge(payment:PaymentRow,p:SquarePayment|undefined,requireKnownId=false){const config=squareConfig();return Boolean(config&&payment.environment===config.environment&&verifiedSquareCharge(p,{locationId:config.locationId,customerId:payment.squareCustomerId,referenceId:`visit-${payment.scheduleEventId}`,amountCents:payment.amountCents,...(requireKnownId?{paymentId:payment.squarePaymentId}:{})}))}

/** Work out what a completed meal prep visit costs and record it; charge the card if we can. */
export async function chargeCompletedVisit(eventId: number): Promise<ChargeOutcome> {
  const event = await getEvent(eventId);
  if (!event || event.status !== "completed") return { outcome: "error", message: "Visit isn't completed." };
  if (event.serviceType !== "meal_prep") return { outcome: "not-autopay", message: "Casey bills dinners and events with a pay link." };
  if (!event.customerEmail) return { outcome: "not-autopay", message: "No customer account on this visit. Casey will bill it." };

  const error = validateMealPrepVisit(event, await getCookbook());
  if (error) return { outcome: "error", message: error };
  const charge = bookedMealPrepCharge(event.packageName, event.priceCents, event.groceryCents);
  if (!charge) return { outcome: "error", message: "Review the booked service price and grocery receipt before billing." };
  if(!await receiptPresent(event))return {outcome:"error",message:RECEIPT_REQUIRED};
  const { serviceCents, groceryCents } = charge;
  const held = groceryCents > GROCERY_REVIEW_CENTS;
  const payment = await upsertVisitCharge({
    scheduleEventId: event.id,
    customerEmail: event.customerEmail,
    description: `${event.packageName} visit, ${prettyVisitDate(event.serviceDate)}`,
    serviceCents,
    groceryCents,
    environment: squareConfig()?.environment ?? "",
    status: held ? "review" : "pending",
  });
  if (payment.status === "review") {
    if (held) await emailOwnerReview(payment);
    return { outcome: "held", message: `Groceries over ${dollars(GROCERY_REVIEW_CENTS)}: waiting for Casey to approve the charge.` };
  }
  return runVisitCharge(payment);
}

/** Owner approves a held charge (large grocery total) and it runs right away. */
export async function approveHeldCharge(paymentId: number): Promise<ChargeOutcome> {
  if (!(await claimPayment(paymentId, ["review"], "pending", { error: "" }))) {
    return { outcome: "already", message: "This charge isn't waiting for approval any more." };
  }
  const payment = await getPayment(paymentId);
  return payment ? runVisitCharge(payment) : { outcome: "error", message: "Payment not found." };
}

const HOUR = 60 * 60 * 1000;

/**
 * Try (or retry) a visit charge against the customer's saved card.
 *
 * States: pending -> processing -> paid | failed | unknown.
 * - failed: Square definitely refused (no money moved). A retry uses a NEW key.
 * - unknown: timeout / Square error / not-yet-completed. Money may have moved, so a
 *   retry resends the SAME key and Square returns the original result instead of
 *   charging again. After 24 hours we stop resending and ask Casey to check Square.
 */
export async function runVisitCharge(payment: PaymentRow): Promise<ChargeOutcome> {
  if (payment.kind !== "visit_charge") return { outcome: "error", message: "Not a visit charge." };
  if (payment.status === "paid") { await emailReceipt(payment); return { outcome: "already", message: "Already paid." }; }
  if (payment.status === "canceled") return { outcome: "already", message: "This charge was cancelled." };
  if (payment.status === "review") return { outcome: "held", message: "This charge is waiting for Casey to approve it." };

  // Never charge a visit that isn't finished, or one that was billed another way.
  const event = await getEvent(payment.scheduleEventId);
  if (!event || event.status !== "completed") return { outcome: "error", message: "The visit isn't marked completed." };
  if (event.serviceType !== "meal_prep" || event.customerEmail.toLowerCase() !== payment.customerEmail.toLowerCase()) {
    return { outcome: "error", message: "The visit's billing details changed. Review the payment before retrying." };
  }
  const expected = bookedMealPrepCharge(event.packageName, event.priceCents, event.groceryCents);
  if (validateMealPrepVisit(event, await getCookbook()) || !expected || !matchesVisitCharge(payment, expected)) {
    return { outcome: "error", message: "The visit's current service or grocery amount differs from this payment. Reconcile it before retrying." };
  }
  if(!await receiptPresent(event))return {outcome:"error",message:RECEIPT_REQUIRED};
  const others = await listPaymentsForEvent(payment.scheduleEventId);
  if (others.some((p) => p.kind === "pay_link" && (p.status === "paid" || p.status === "link_sent"))) {
    await claimPayment(payment.id, ["pending", "failed"], "canceled", { error: "Billed with a pay link instead." });
    return { outcome: "already", message: "This visit was billed with a pay link instead." };
  }

  if (others.some(p => p.kind === "pay_link" && (["pending", "unknown"].includes(p.status) || (p.status === "failed" && p.error.includes("Square didn't answer"))))) {
    return { outcome: "held", message: "A pay link is being created or requires reconciliation." };
  }
  const config = squareConfig();
  if (!config) return { outcome: "awaiting-card", message: "Card payments aren't switched on yet." };
  if (payment.environment && payment.environment !== config.environment) {
    return { outcome: "error", message: `This charge was recorded in ${payment.environment} mode and can't run in ${config.environment}. Cancel it and bill the visit again.` };
  }
  const profile = await billingProfileFor(payment.customerEmail);

  const age = Date.now() - Date.parse(payment.updatedAt);
  const resendSameKey = payment.status === "unknown" || (payment.status === "processing" && age > 5 * 60 * 1000);
  if (resendSameKey && age > 24 * HOUR) {
    return { outcome: "error", message: "Over a day old: check this payment in your Square dashboard, then mark it paid or failed." };
  }

  let cardId: string;
  let customerId: string;
  let key: string;
  if (resendSameKey) {
    // Ask Square what happened to the attempt we know about before sending anything.
    if (payment.squarePaymentId) {
      const known = await retrievePayment(payment.squarePaymentId);
      if (known.ok) {
        const settled = await settleFromSquare(payment, known.data.payment, [payment.status], true);
        if (settled) return settled;
      }
    }
    // A resend must match the original request exactly (same card), or Square
    // rejects the reused key and a later retry could charge a second time.
    // Never reconstruct an ambiguous attempt using a different card/customer or revoked consent.
    cardId = payment.cardId;
    customerId = payment.squareCustomerId;
    if(!cardId||!customerId||profile?.cardId!==cardId||profile?.squareCustomerId!==customerId||!profile.autopayConsentAt)return {outcome:"error",message:"Original payment identity or consent is unavailable or changed. Reconcile in Square before any new charge."};
    key = payment.idempotencyKey;
  } else {
    if (!profile?.cardId || !profile.squareCustomerId || !profile.autopayConsentAt) {
      return { outcome: "awaiting-card", message: "The customer hasn't saved a card yet. It will be charged when they do." };
    }
    if (payment.status === "failed") {
      // A new key can charge again, so first make sure no earlier attempt for this visit went through.
      const earlier = await findPaymentsByReference(`visit-${payment.scheduleEventId}`, payment.createdAt);
      if (!earlier.ok) return { outcome: "error", message: "Couldn't check Square for an earlier charge, so nothing was charged. Try again in a minute." };
      const livePayments=earlier.data.filter(p=>LIVE_SQUARE_PAYMENT.has(p.status));
      if(livePayments.length>1){await claimPayment(payment.id,["failed"],"unknown",{error:"Several live payments match this visit. Owner reconciliation required."},payment.updatedAt);return {outcome:"error",message:"Several live payments match this visit. Do not charge again."}}
      const live = livePayments[0];
      if (live) {
        const settled = await settleFromSquare(payment, live, ["failed"]);
        return settled ?? { outcome: "already", message: "Square already has a charge for this visit. Check the Billing tab." };
      }
    }
    cardId = profile.cardId;
    customerId = profile.squareCustomerId;
    key = payment.status === "failed" ? nextVisitChargeKey(payment.scheduleEventId, payment.idempotencyKey) : payment.idempotencyKey;
  }

  const from = [payment.status];
  if (!resendSameKey && !["pending", "failed"].includes(payment.status)) return { outcome: "already", message: "This charge is already being processed." };
  const attempt = await claimPayment(payment.id, from, "processing", { idempotencyKey: key, cardId, squareCustomerId:customerId, environment: config.environment }, payment.updatedAt);
  if (!attempt) {
    return { outcome: "already", message: "This charge is already being processed." };
  }

  const result = await chargeCard({
    cardId,
    customerId,
    amountCents: payment.amountCents,
    idempotencyKey: key,
    referenceId: `visit-${payment.scheduleEventId}`,
    note: payment.description,
    buyerEmail: payment.customerEmail,
  });

  if(result.ok&&!matchesProviderCharge(attempt,result.data.payment)){
    const uncertain=await claimPayment(payment.id,["processing"],"unknown",{error:PROVIDER_MISMATCH,squarePaymentId:result.data.payment?.id??""},attempt.updatedAt);
    if(uncertain)await emailOwnerUnknown(uncertain);
    return {outcome:"error",message:PROVIDER_MISMATCH,ownerAlertAttempted:Boolean(uncertain)};
  }
  if (result.ok && result.data.payment.status === "COMPLETED") {
    const paid = await claimPayment(payment.id, ["processing"], "paid", {
      error: "",
      squarePaymentId: result.data.payment.id,
      receiptUrl: safeProviderUrl(result.data.payment.receipt_url),
      paidAt: new Date().toISOString(),
      receiptNoticeState:"pending",receiptNoticeAt:"",
    }, attempt.updatedAt);
    if (!paid) return { outcome: "already", message: "A newer attempt owns this charge." };
    if (paid) await emailReceipt(paid);
    return { outcome: "paid", amountCents: payment.amountCents, message: `Charged ${dollars(payment.amountCents)}.` };
  }

  if (!result.ok && result.definite) {
    // Square refused: nothing was charged, so a later retry with a new key is safe.
    const failed = await claimPayment(payment.id, ["processing"], "failed", { error: result.message }, attempt.updatedAt);
    if (!failed) return { outcome: "already", message: "A newer attempt owns this charge." };
    if (failed) await emailChargeFailed(failed, result.category === "PAYMENT_METHOD_ERROR");
    return { outcome: "failed", message: result.message };
  }

  // Outcome unknown: keep the same key and card for any retry.
  const message = result.ok ? `Square says the payment is ${result.data.payment.status.toLowerCase()}. Retry to check again.` : result.message;
  const unknown = await claimPayment(payment.id, ["processing"], "unknown", {
    error: message,
    squarePaymentId: result.ok ? result.data.payment.id : payment.squarePaymentId,
  }, attempt.updatedAt);
  if (!unknown) return { outcome: "already", message: "A newer attempt owns this charge." };
  if (unknown) await emailOwnerUnknown(unknown);
  return { outcome: "error", message,ownerAlertAttempted:Boolean(unknown) };
}

/**
 * Record what Square says about a payment we found for this visit. Returns null
 * when Square's answer doesn't settle anything and the caller should carry on.
 */
async function settleFromSquare(payment: PaymentRow, found: SquarePayment, from: string[],requireKnownId=false): Promise<ChargeOutcome | null> {
  if(!matchesProviderCharge(payment,found,requireKnownId)){
    const uncertain=await claimPayment(payment.id,from,"unknown",{error:PROVIDER_MISMATCH,squarePaymentId:found?.id||payment.squarePaymentId},payment.updatedAt);
    if(uncertain&&payment.error!==PROVIDER_MISMATCH)await emailOwnerUnknown(uncertain);
    return {outcome:"error",message:PROVIDER_MISMATCH};
  }
  if (found.status === "COMPLETED") {
    if (!(await claimPayment(payment.id, from, "paid", { squarePaymentId: found.id, receiptUrl: safeProviderUrl(found.receipt_url), paidAt: new Date().toISOString(), error: "",receiptNoticeState:"pending",receiptNoticeAt:"" }, payment.updatedAt))) {
      return { outcome: "already", message: "This charge changed while checking Square. Refresh Billing." };
    }
    const paid = await getPayment(payment.id);
    if (paid) await emailReceipt(paid);
    return { outcome: "paid", amountCents: payment.amountCents, message: `Square shows ${dollars(payment.amountCents)} was already charged. Marked paid.` };
  }
  if (from.includes("failed") && LIVE_SQUARE_PAYMENT.has(found.status)) {
    // An earlier attempt is still going through at Square: wait for it rather than charge again.
    await claimPayment(payment.id, from, "unknown", { squarePaymentId: found.id, error: `Square shows an earlier charge that is ${found.status.toLowerCase()}. Retry later to check it.` }, payment.updatedAt);
    return { outcome: "error", message: "Square shows an earlier charge for this visit that hasn't finished. Retry later to check it." };
  }
  if (found.status === "FAILED" || found.status === "CANCELED") {
    await claimPayment(payment.id, from, "failed", { error: "Square shows this charge didn't go through. Retry to charge again." }, payment.updatedAt);
    return { outcome: "failed", message: "Square shows this charge didn't go through. Retry to charge again." };
  }
  return null;
}

/** When a customer saves a card, run any visit charges that were waiting for one. */
export async function chargeWaitingVisits(email: string) {
  const waiting = await listPendingVisitCharges(email);
  const results = [];
  for (const payment of waiting) results.push(await runVisitCharge(payment));
  return results;
}

/** Owner creates a Square pay link (dinners, catering, or anything off-schedule) and emails it. */
export async function sendPayLink(input: { customerEmail: string; customerName: string; description: string; amountCents: number; scheduleEventId: number; createdBy: string }) {
  const config = squareConfig();
  if (!config) return { ok: false as const, error: "Card payments aren't switched on yet." };
  let cardCharge: PaymentRow | null = null;
  let split = { serviceCents: input.amountCents, groceryCents: 0 };
  if (input.scheduleEventId) {
    const event = await getEvent(input.scheduleEventId);
    if (!event) return { ok: false as const, error: "Visit not found." };
    if (event.serviceType === "meal_prep") {
      const charge = bookedMealPrepCharge(event.packageName, event.priceCents, event.groceryCents);
      if (validateMealPrepVisit(event, await getCookbook()) || !charge || event.status !== "completed" || event.customerEmail !== input.customerEmail || input.amountCents !== charge.amountCents) {
        return { ok: false as const, error: "For a meal prep booking, use the completed visit's service price plus actual groceries and its customer email." };
      }
      if(!await receiptPresent(event))return {ok:false as const,error:RECEIPT_REQUIRED};
      split = charge;
      // Establish the single card-charge row even when no card attempt exists yet.
      // The link and autopay then compete for the same row before a link is sent.
      await upsertVisitCharge({
        scheduleEventId: event.id, customerEmail: event.customerEmail, description: input.description,
        serviceCents: charge.serviceCents, groceryCents: charge.groceryCents,
        environment: config.environment, status: "pending",
      });
    }
    // Billing a visit by link replaces any card charge that hasn't gone through.
    cardCharge = await getVisitCharge(input.scheduleEventId);
    if (cardCharge && ["paid", "processing", "unknown"].includes(cardCharge.status)) {
      return { ok: false as const, error: "This visit's card charge has already gone through or is being processed." };
    }
    const links = await listPaymentsForEvent(input.scheduleEventId);
    if (links.some((p) => p.kind === "pay_link" && (p.status === "link_sent" || p.status === "paid" || p.status === "unknown" || p.status === "pending" || (p.status === "failed" && p.error.includes("Square didn't answer"))))) {
      return { ok: false as const, error: "This visit already has an invoice out or paid. Cancel that one first if it needs to change." };
    }
  }
  if (cardCharge?.status === "failed") {
    const earlier = await findPaymentsByReference(`visit-${cardCharge.scheduleEventId}`, cardCharge.createdAt);
    if (!earlier.ok || earlier.data.some(p => LIVE_SQUARE_PAYMENT.has(p.status))) return { ok: false as const, error: "Reconcile the earlier card attempt before issuing a link." };
  }
  const row = await createPayLinkRow({ ...input, ...split, environment: config.environment });
  if (!row) return { ok: false as const, error: "A payment link already exists or is being created for this visit." };
  const site = publicSiteUrl();
  const link = await createPaymentLink({
    name: input.description,
    amountCents: input.amountCents,
    idempotencyKey: row.idempotencyKey,
    buyerEmail: input.customerEmail,
    redirectUrl: `${site}/account?paid=1`,
    note: `Driftline #${row.id}`,
  });
  if (!link.ok) {
    // The card charge is left alone, so the visit is still billed one way or another.
    const error = link.definite ? link.message : "Square didn't answer. Check your Square dashboard for a new payment link before sending another.";
    await updatePayment(row.id, { status: link.definite ? "failed" : "unknown", error });
    return { ok: false as const, error };
  }
  const createdLink=link.data.payment_link;
  const checkoutUrl=safeProviderUrl(createdLink?.url);
  if(!createdLink?.id||!createdLink.order_id||!checkoutUrl){
    await claimPayment(row.id,["pending"],"unknown",{squareLinkId:createdLink?.id??"",squareOrderId:createdLink?.order_id??"",error:"Provider checkout response could not be verified. Reconcile before creating another invoice."});
    return {ok:false as const,error:"Checkout provider response could not be verified. Do not create another invoice."};
  }
  await updatePayment(row.id, { squareLinkId: createdLink.id, squareOrderId: createdLink.order_id, linkUrl: checkoutUrl });

  // Only now switch off the card charge. If it started meanwhile, switch the link off instead.
  if (cardCharge && cardCharge.status !== "canceled") {
    const switched = await claimPayment(cardCharge.id, ["pending", "failed", "review"], "canceled", { error: "Billed with a pay link instead." });
    if (!switched) {
      const deleted = await deletePaymentLink(link.data.payment_link.id).catch(() => null);
      await claimPayment(row.id, ["pending"], "unknown", { error: "Card charge started first. Reconcile the unsent link in Square." });
      if (deleted?.ok) await refreshPayLink(row.id);
      return { ok: false as const, error: "The card charge started while the link was being made, so the link was switched off. Check Billing." };
    }
  }
  const saved = await claimPayment(row.id,["pending"],"link_sent",{invoiceNoticeState:"pending",invoiceNoticeAt:""});
  if(!saved)return {ok:false as const,error:"Checkout was created but its current state could not be verified. Reconcile before issuing another."};
  await emailPayLink(saved,input.customerName);
  return {ok:true as const,payment:await getPayment(saved.id)};
}

/**
 * Ask Square whether a pay link has been paid (used by the webhook and the
 * "Check payment" button). Also catches links that were cancelled here but paid
 * anyway, so money never goes unnoticed.
 */
export async function refreshPayLink(paymentId: number, confirmUnpaid = false): Promise<PaymentRow | null> {
  const payment=await getPayment(paymentId);
  if(!payment||payment.kind!=="pay_link"||!["link_sent","canceled","unknown"].includes(payment.status)||!payment.squareOrderId)return confirmUnpaid?null:payment;
  const config=squareConfig();if(!config||payment.environment!==config.environment)return confirmUnpaid?null:payment;
  const uncertain=async(reason:string)=>{
    if(payment.status!=="unknown"||payment.error!==reason)await claimPayment(payment.id,[payment.status],"unknown",{error:reason},payment.updatedAt);
    return confirmUnpaid?null:await getPayment(payment.id);
  };
  const response=await retrieveOrder(payment.squareOrderId);
  if(!response.ok)return uncertain("Unable to verify provider order. Reconcile before issuing another payment.");
  const order=response.data.order;
  if(!order||order.id!==payment.squareOrderId||order.location_id!==config.locationId||!squareMoneyMatches(order.total_money,payment.amountCents))return uncertain("Provider order identity, location, currency or total does not match this invoice. Owner review required.");
  const tenders=order.tenders??[];
  if(tenders.length>1)return uncertain("Multiple or partial tenders require owner reconciliation. Do not issue another invoice.");
  let completed:SquarePayment|undefined;
  if(tenders.length===1){
    const tender=tenders[0];if(!tender.payment_id)return uncertain("The payment tender is missing its provider identifier.");
    const result=await retrievePayment(tender.payment_id);
    if(!result.ok)return uncertain("Unable to verify provider payment. Reconcile before issuing another invoice.");
    const p=result.data.payment;
    if(!verifiedSquareOrderPayment(p,{locationId:config.locationId,orderId:payment.squareOrderId,paymentId:tender.payment_id,amountCents:payment.amountCents}))return uncertain("Provider payment identity, location, currency or total did not match this invoice. Owner review required.");
    if(p.status==="COMPLETED"){
      if(order.state!=="COMPLETED")return uncertain("The provider reports a completed payment but the matching order is not completed. Owner review required.");
      completed=p;
    }else if(!["FAILED","CANCELED"].includes(p.status))return uncertain("Payment is still pending or unconfirmed in Square.");
  }
  if(!completed){
    if(confirmUnpaid)return order.state==="CANCELED"?payment:null;
    if(order.state==="CANCELED")return payment.status==="canceled"?payment:uncertain("Provider confirms the order is canceled and unpaid. Owner may reconcile it before issuing another invoice.");
    if(order.state!=="OPEN"&&order.state!=="DRAFT")return uncertain("Provider order state cannot establish whether this invoice is payable.");
    if(payment.status==="link_sent")await emailPayLink(payment,"");
    else if(payment.status==="unknown"&&payment.error.startsWith("Unable to verify provider order")){
      const live=await claimPayment(payment.id,["unknown"],"link_sent",{error:""},payment.updatedAt);if(live)await emailPayLink(live,"");
    }
    return await getPayment(payment.id);
  }
  const wasCanceled=payment.status==="canceled";
  if(!(await claimPayment(payment.id,[payment.status],"paid",{squarePaymentId:completed.id,receiptUrl:safeProviderUrl(completed.receipt_url),paidAt:new Date().toISOString(),error:wasCanceled?"Paid after it was cancelled. Refund in Square if needed.":""},payment.updatedAt)))return getPayment(payment.id);
  const updated=await getPayment(payment.id);if(updated)await emailOwnerPaid(updated,wasCanceled);return updated;
}

/** Owner recovery for a notice that was never attempted; never resend unknown/sending/legacy mail. */
export async function recoverPaymentNotice(id:number){
  const p=await getPayment(id);if(!p)return {ok:false as const,error:"Payment not found."};
  if(p.kind==="visit_charge"&&p.status==="paid"&&p.receiptNoticeState==="pending")await emailReceipt(p);
  else if(p.kind==="pay_link"&&p.status==="link_sent"&&p.invoiceNoticeState==="pending")await refreshPayLink(id);
  else return {ok:false as const,error:"Only a notice that has not been attempted can be recovered automatically."};
  return {ok:true as const,payment:await getPayment(id)};
}

/** Owner resolves a charge after checking the Square dashboard by hand. */
export async function resolveByHand(paymentId: number, outcome: "paid" | "failed") {
  const payment=await getPayment(paymentId);
  if(!payment||!["unknown","processing"].includes(payment.status))return {ok:false as const,error:"Only unconfirmed charges can be resolved by hand."};
  if(payment.status==="processing"&&Date.now()-Date.parse(payment.updatedAt)<5*60*1000)return {ok:false as const,error:"This processor attempt may still be in flight. Wait and reconcile it before changing its state."};
  if(payment.kind==="pay_link"){
    if(!payment.squareOrderId)return {ok:false as const,error:"The provider order is missing; reconcile it in Square without issuing a replacement invoice here."};
    const verified=await refreshPayLink(paymentId,outcome==="failed");
    if(outcome==="paid")return verified?.status==="paid"?{ok:true as const,payment:verified}:{ok:false as const,error:"Square did not verify this invoice's exact completed payment."};
    if(!verified||verified.status==="paid")return {ok:false as const,error:"Square did not establish that this invoice is canceled and unpaid. Keep it blocked."};
    const claimed=await claimPayment(payment.id,[payment.status],"failed",{error:"Square confirmed the invoice order is canceled and unpaid."},payment.updatedAt);
    return claimed?{ok:true as const,payment:claimed}:{ok:false as const,error:"The invoice changed; recheck it."};
  }
  if(outcome==="failed"){
    const config=squareConfig();if(!config||payment.environment!==config.environment)return {ok:false as const,error:"Cannot verify the original provider environment."};
    if(payment.squarePaymentId){const known=await retrievePayment(payment.squarePaymentId);if(!known.ok||!matchesProviderCharge(payment,known.data.payment,true)||!["FAILED","CANCELED"].includes(known.data.payment.status))return {ok:false as const,error:"The known payment has not been verified as failed or canceled. Do not retry."};}
    const earlier=await findPaymentsByReference(`visit-${payment.scheduleEventId}`,payment.createdAt);
    if(!earlier.ok||earlier.data.some(p=>LIVE_SQUARE_PAYMENT.has(p.status)))return {ok:false as const,error:"Square has an unresolved live attempt, or its result could not be checked. Do not retry."};
  }
  const claimed=await claimPayment(payment.id,[payment.status],outcome,{error:outcome==="paid"?"Marked paid by Casey after manual Square review (not automatic verification).":"Owner reconciliation found no live provider payment.",...(outcome==="paid"?{paidAt:new Date().toISOString()}: {})},payment.updatedAt);
  if(!claimed)return {ok:false as const,error:"The payment changed while reconciling. Refresh Billing."};
  return {ok:true as const,payment:await getPayment(payment.id)};
}

// ---------------------------------------------------------------- emails

const money = (cents: number) => dollars(cents);

function receiptLines(p: PaymentRow): [string, string][] {
  return [
    ["For", p.description],
    ...(p.groceryCents ? ([["Service", money(p.serviceCents)], ["Groceries", money(p.groceryCents)]] as [string, string][]) : []),
    ["Total", money(p.amountCents)],
  ];
}

function box(title: string, lines: [string, string][], note: string, button?: { href: string; label: string }) {
  const rows = lines
    .map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;color:#596568">${escapeHtml(k)}</td><td style="padding:6px 0"><b>${escapeHtml(v)}</b></td></tr>`)
    .join("");
  return `<div style="font-family:Arial,sans-serif;font-size:15px;max-width:560px;color:#16232f">
<h2 style="font-family:Georgia,serif;font-weight:400;margin:0 0 14px">${escapeHtml(title)}</h2>
<table style="border-collapse:collapse;margin:0 0 16px">${rows}</table><p style="color:#34454c">${escapeHtml(note)}</p>
${button ? `<p><a href="${escapeHtml(button.href)}" style="background:#7a6032;color:#fff;padding:11px 18px;text-decoration:none;font-weight:bold;display:inline-block">${escapeHtml(button.label)}</a></p>` : ""}
<p style="color:#596568;font-size:13px">Driftline Provisions · Astoria, Oregon</p></div>`;
}
const plain = (title: string, lines: [string, string][], note: string, link = "") =>
  [title, "", ...lines.map(([k, v]) => `${k}: ${v}`), "", note, link].join("\n").trim();

/** Durable once-only notification attempt. Recover pending only; never automatically resend an ambiguous delivery. */
async function trackedNotice(p:PaymentRow,kind:"receipt"|"invoice",send:(p:PaymentRow)=>Promise<boolean>){
  const claim=await claimPaymentNotice(p.id,kind).catch(()=>null);if(!claim)return;
  const accepted=await send(claim.payment).catch(()=>false);
  await finishPaymentNotice(p.id,kind,claim.claimTime,accepted).catch(error=>console.error("[billing] notification result not recorded",error));
}
async function emailReceipt(p: PaymentRow) {return trackedNotice(p,"receipt",async p=>{
  const lines = receiptLines(p);
  const note = "Thank you! Your card on file was charged. Questions about a charge? Just reply.";
  return sendEmail({
    to: p.customerEmail,
    subject: `Receipt: ${money(p.amountCents)} for your Driftline visit`,
    text: plain("Payment received", lines, note, p.receiptUrl),
    html: box("Payment received", lines, note, p.receiptUrl ? { href: p.receiptUrl, label: "View Square receipt" } : undefined),
  });
})}

async function emailChargeFailed(p: PaymentRow, tellCustomer: boolean) {
  const site = publicSiteUrl();
  const lines = receiptLines(p);
  if (tellCustomer) await sendEmail({
    to: p.customerEmail,
    subject: "We couldn't charge your card for your Driftline visit",
    text: plain("Your card didn't go through", lines, `${p.error} Please update your card in your account.`, `${site}/account#billing`),
    html: box("Your card didn't go through", lines, `${p.error} Please update your card in your account and we'll try again.`, {
      href: `${site}/account#billing`,
      label: "Update your card",
    }),
  });
  await sendEmail({
    to: ownerEmails(),
    subject: `Card declined: ${p.customerEmail} (${money(p.amountCents)})`,
    text: plain("A visit charge failed", [...lines, ["Customer", p.customerEmail], ["Reason", p.error]], "Retry or send a pay link from the Billing tab.", `${site}/portal`),
    html: box("A visit charge failed", [...lines, ["Customer", p.customerEmail], ["Reason", p.error]], "Retry or send a pay link from the Billing tab.", {
      href: `${site}/portal`,
      label: "Open Billing",
    }),
  });
}

async function emailPayLink(p: PaymentRow, name: string) {return trackedNotice(p,"invoice",async p=>{
  const lines: [string, string][] = [["For", p.description], ["Amount", money(p.amountCents)]];
  const first = name.trim().split(/\s+/)[0] || "there";
  const note = "Pay securely with Square. Card details go straight to Square; Driftline never sees them.";
  return sendEmail({
    to: p.customerEmail,
    subject: `Your Driftline invoice: ${money(p.amountCents)}`,
    text: plain(`Hi ${first},`, lines, note, p.linkUrl),
    html: box(`Hi ${first}, here's your invoice`, lines, note, { href: p.linkUrl, label: `Pay ${money(p.amountCents)}` }),
  });
})}

async function emailOwnerUnknown(p: PaymentRow) {
  const site = publicSiteUrl();
  const lines: [string, string][] = [...receiptLines(p), ["Customer", p.customerEmail]];
  const note = "Square did not confirm the exact charge. Reconcile the original payment in Billing; do not issue a second charge while the result is uncertain.";
  await sendEmail({
    to: ownerEmails(),
    subject: `Charge not confirmed: ${p.customerEmail} (${money(p.amountCents)})`,
    text: plain("A charge needs a second look", lines, note, `${site}/portal`),
    html: box("A charge needs a second look", lines, note, { href: `${site}/portal`, label: "Open Billing" }),
  });
}

async function emailOwnerReview(p: PaymentRow) {
  const site = publicSiteUrl();
  const lines: [string, string][] = [...receiptLines(p), ["Customer", p.customerEmail]];
  const note = `The grocery total is over ${money(GROCERY_REVIEW_CENTS)}, so the card wasn't charged yet. Check the receipt photo, then approve the charge or send a pay link with the right amount.`;
  await sendEmail({
    to: ownerEmails(),
    subject: `Approve charge: ${p.customerEmail} (${money(p.amountCents)})`,
    text: plain("A charge is waiting for your OK", lines, note, `${site}/portal`),
    html: box("A charge is waiting for your OK", lines, note, { href: `${site}/portal`, label: "Open Billing" }),
  }).catch(() => false);
}

async function emailOwnerPaid(p: PaymentRow, afterCancel = false) {
  await sendEmail({
    to: ownerEmails(),
    subject: `${afterCancel ? "Paid after cancelling" : "Paid"}: ${money(p.amountCents)} from ${p.customerEmail}`,
    text: plain("Invoice paid", [["For", p.description], ["Amount", money(p.amountCents)], ["Customer", p.customerEmail]], ""),
    html: box("Invoice paid", [["For", p.description], ["Amount", money(p.amountCents)], ["Customer", p.customerEmail]], "It's marked paid in your Billing tab."),
  });
}

/**
 * A finished visit that did not get charged and will not fix itself without
 * someone acting: tell the owner right away instead of waiting for them to
 * notice it in the Billing tab. Failed and unknown charges already email the owner.
 */
export async function alertOwnerNotCharged(eventId: number, reason: string): Promise<void> {
  const event = await getEvent(eventId).catch(() => null);
  if (!event) return;
  const site = publicSiteUrl();
  const lines: [string, string][] = [
    ["Client", event.household],
    ["Customer", event.customerEmail || "No account on this visit"],
    ["Visit", `${prettyVisitDate(event.serviceDate)}${event.packageName ? `, ${event.packageName}` : ""}`],
    ["Why", reason],
  ];
  const note = "The visit is finished but nothing has been charged. Open Billing to send a pay link or retry once the card is saved.";
  await sendEmail({
    to: ownerEmails(),
    subject: `Not charged yet: ${event.household}, ${prettyVisitDate(event.serviceDate)}`,
    text: plain("A finished visit was not charged", lines, note, `${site}/portal`),
    html: box("A finished visit was not charged", lines, note, { href: `${site}/portal`, label: "Open Billing" }),
  }).catch(() => false);
}
