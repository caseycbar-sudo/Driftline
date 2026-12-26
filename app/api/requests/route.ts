import { NextResponse } from "next/server";
import { getUser } from "../../auth";
import { isCrossSiteRequest } from "../../auth-core";
import { getOrCreateCustomer } from "../../../db/customers";
import { getPricing } from "../../../db/pricing";
import { getCookbook } from "../../../db/cookbook";
import { createRequest, findRecentRequest, getRequest, listForCustomer, patchRequest, type SessionRequest } from "../../../db/requests";
import { getEvent } from "../../../db/schedule";
import { squareConfig } from "../../square";
import { createInquiry } from "../../../db/private-chef";
import { notifyNewInquiry } from "../../notify";
import { unavailableBetween } from "../../../db/availability";
import { BUSINESS_PHONE, earliestDate, insideCancelWindow, isDessertCategory, isOpenForCustomerChange, latestDate, parseRequestInput, profileGaps } from "../../request-core";
import { notifyCustomerCancelled, notifyOwnerLateChangeAttempt, notifyRequestSubmitted } from "../../request-emails";
import { customerView } from "../../request-view";
import { unreadByRequest } from "../../../db/messages";
import { billingProfileFor } from "../../billing";

export const dynamic = "force-dynamic";

const fail = (error: string, status = 400, field?: string) => NextResponse.json({ error, field }, { status });

export async function GET() {
  const user = await getUser();
  if (!user) return fail("Sign in required", 401);
  const requests = await listForCustomer(user.email);
  const unread = await unreadByRequest("customer", requests.map((r) => r.id)).catch(() => ({}) as Record<number, number>);
  const views = await Promise.all(requests.map(customerView));
  return NextResponse.json(views.map((v) => ({ ...v, unread: unread[v.id] ?? 0 })), { headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (isCrossSiteRequest(request)) return fail("Forbidden", 403);
  const user = await getUser();
  if (!user) return fail("Sign in required", 401);
  const action = String(body.action || "create");
  const profile = await getOrCreateCustomer(user.email, user.displayName);
  const who = { name: profile.fullName || user.displayName, email: user.email, phone: profile.phone };

  // Customers ask Driftline to cancel (a message on the session); Driftline cancels from the portal.
  if (action === "cancel") return fail("To cancel, message Driftline from your session card or call or text " + BUSINESS_PHONE + ". We'll take care of it.", 403);

  if (action === "waitlist") {
    const city = String(body.city || profile.city || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!city) return fail("Tell us which city you are in.", 400, "city");
    const lead = {
      inquiryType: "general" as const,
      fullName: who.name || user.email,
      email: user.email.toLowerCase(),
      phone: who.phone || "",
      preferredDate: "",
      guestCount: 0,
      location: "",
      occasion: "Weekly meal prep",
      details: `Area waitlist: please tell me when you serve ${city}.`,
      zip: "",
      packageName: "",
      serviceFor: "",
    };
    const saved = await createInquiry(lead, `waitlist:${lead.email}`);
    await notifyNewInquiry(lead).catch(() => false);
    return NextResponse.json({ ok: true, id: saved.id });
  }

  if (action !== "create" && action !== "change") return fail("Unknown action.");

  // The profile has to be complete enough for a chef to show up: name, phone, address, city, allergies.
  const gaps = profileGaps(profile);
  if (gaps.length) return fail(`Before you send a request, add ${gaps.join(", ")} to your profile.`, 400, "profile");

  // Once online payments are switched on, a new visit needs a saved card with permission to charge it, so every visit gets paid.
  if (action === "create" && squareConfig()) {
    const billing = await billingProfileFor(user.email);
    if (!billing?.cardId || !billing.autopayConsentAt) return fail("Before you send a request, save a card under Card & receipts on your account page.", 400, "card");
  }

  const existing = action==="change"?await getRequest(Math.round(Number(body.id))):null;
  if(action==="change"&&(!existing||existing.customerEmail!==user.email.toLowerCase()))return fail("We couldn't find that request.",404);
  const pricing = await getPricing();
  const unavailable = await unavailableBetween(earliestDate(), latestDate(), existing?.id??0).catch(() => null);
  if (!unavailable) return fail("We cannot check availability right now. Please try again shortly.",503);
  const cookbook = await getCookbook();
  const dessertIds = new Set(cookbook.filter((r) => r.side === "meal-prep" && isDessertCategory(r.category)).map((r) => r.id));
  const submission = {...body,city:body.city||profile.city};
  const parsed = parseRequestInput(submission, pricing, Date.now(), [], dessertIds);
  if (!parsed.ok) return fail(parsed.error, 400, parsed.field);
  const { input, quote } = parsed;
  if (body.acceptedQuote !== true || body.quotedServiceCents !== quote.totalCents) return fail("Review and confirm the current service quote before submitting.", 409, "menu");

  const dishes: string[] = [];
  for (const id of input.recipeIds) {
    const recipe = cookbook.find((r) => r.id === id && r.side === "meal-prep");
    if (!recipe) return fail("One of those dishes isn't on the meal prep menu any more.", 400, "menu");
    dishes.push(recipe.title);
  }
  const data = {
    recipeIds: input.recipeIds,
    dishes,
    people: input.people,
    packageName: quote.packageName,
    priceCents: quote.totalCents,
    address: input.address || profile.streetAddress,
    city: input.city,
    windows: input.windows,
    accessNotes: input.accessNotes || profile.accessNotes,
    kitchenNotes: input.kitchenNotes || profile.kitchenNotes,
  };

  if(input.windows.some(w=>unavailable.includes(w.date))) {
    if(action==="create"){
      const prior=await findRecentRequest(user.email,data);
      if(prior)return NextResponse.json(await customerView(prior),{status:200});
    }
    const blocked=parseRequestInput(submission,pricing,Date.now(),unavailable,dessertIds);
    if(!blocked.ok)return fail(blocked.error,400,blocked.field);
    return fail("Availability changed. Choose another time.",409);
  }

  if (action === "create") {
    const {newlyCreated,...created}=await createRequest(user.email,data);
    if(newlyCreated!==false)await notifyRequestSubmitted(created,who);
    return NextResponse.json(await customerView(created),{status:newlyCreated===false?200:201});
  }

  if (!existing || existing.customerEmail !== user.email.toLowerCase()) return fail("We couldn't find that request.", 404);
  if (!isOpenForCustomerChange(existing.status)) return fail("That request is already closed.", 409);
  let status: SessionRequest["status"] = "requested";
  let scheduleEventId = 0;
  // needs_new_time can answer a change request on a booked visit, and that visit is still live.
  const mayHaveVisit = existing.status === "scheduled" || existing.status === "change_requested" || existing.status === "needs_new_time" || existing.status === "awaiting_chef";
  const booked = mayHaveVisit && existing.scheduleEventId > 0 ? await getEvent(existing.scheduleEventId) : null;
  const liveVisit = booked && booked.status !== "cancelled" ? booked : null;
  if (liveVisit && ["completed","shopping","in-progress"].includes(liveVisit.status)) return fail("This visit has started or finished. Contact Driftline to review any changes.", 409);
  if (liveVisit?.serviceDate && insideCancelWindow(liveVisit.serviceDate, liveVisit.startTime)) {
    await notifyOwnerLateChangeAttempt(liveVisit, who, "change");
    return fail(`This visit is less than 48 hours away. Please call or text Driftline at ${BUSINESS_PHONE} so we can work it out together.`, 409);
  }
  if (existing.status === "scheduled" || existing.status === "change_requested" || (existing.status === "needs_new_time" && liveVisit)) {
    // A chef is already booked: keep the visit until the admin approves the new time.
    status = "change_requested";
    scheduleEventId = existing.scheduleEventId;
  }
  const releaseId = existing.status === "awaiting_chef" ? existing.scheduleEventId : 0;
  const updated = await patchRequest(existing.id, { ...data, status, scheduleEventId, suggestedTimes: [], adminNote: "", remindedAt: "" }, existing.updatedAt, releaseId, releaseId ? liveVisit?.updatedAt : undefined);
  if (!updated) return fail("The request or visit changed. Refresh and try again.", 409);
  if (releaseId) {
    const released = await getEvent(releaseId);
    if (released) await notifyCustomerCancelled(released, who, true);
  }
  if (updated) await notifyRequestSubmitted(updated, who, true, existing);
  return NextResponse.json(updated ? await customerView(updated) : { ok: true });
}
