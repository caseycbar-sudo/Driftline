import { NextResponse } from "next/server";
import { requireStaffRole } from "../../staff-auth";
import { isCrossSiteRequest } from "../../auth-core";
import { findChefConflicts, isRealDate, parseVisit, weeklyDates, type VisitInput } from "../../schedule-core";
import { VISIT_DEFAULTS, createEvent, deleteEvent, getEvent, listChefDay, listEvents, patchEvent } from "../../../db/schedule";
import { getInquiry, markInquiryBooked } from "../../../db/private-chef";
import { bookedMealPrepFromName } from "../../pricing-core";
import { getCookbook } from "../../../db/cookbook";
import { validateMealPrepVisit } from "../../meal-prep-visit";
import { notifyVisitChange } from "../../visit-emails";

export const dynamic = "force-dynamic";

const forbidden = () => NextResponse.json({ error: "Owner access required" }, { status: 403 });

/** Other visits this chef already has that overlap in time. */
async function conflictsFor(visit: VisitInput & { id?: number }) {
  if (!visit.chefEmail) return [];
  const day = await listChefDay(visit.chefEmail, visit.serviceDate);
  return findChefConflicts({ id: visit.id ?? 0, ...visit }, day).map((c) => ({
    id: c.id,
    household: c.household,
    startTime: c.startTime,
    endTime: c.endTime,
  }));
}

export async function GET(request: Request) {
  if (!(await requireStaffRole("admin"))) return forbidden();
  const url = new URL(request.url);
  const start = url.searchParams.get("start") ?? "",
    end = url.searchParams.get("end") ?? "";
  if (!isRealDate(start) || !isRealDate(end)) return NextResponse.json({ error: "Pick a date range." }, { status: 400 });
  return NextResponse.json(await listEvents(start, end), { headers: { "cache-control": "private, no-store" } });
}

/** Create a visit, or a weekly series when `repeatWeeks` > 1. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (isCrossSiteRequest(request)) return forbidden();
  const owner = await requireStaffRole("admin");
  if (!owner) return forbidden();
  const parsed = parseVisit(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const visit = { ...VISIT_DEFAULTS, ...parsed.visit } as VisitInput;

  if (visit.inquiryId && (await getInquiry(visit.inquiryId))?.inquiryType === "meal_prep" && visit.serviceType !== "meal_prep") return NextResponse.json({ error: "Meal prep inquiries need a meal prep quote." }, { status: 400 });
  const quote = visit.serviceType === "meal_prep" ? bookedMealPrepFromName(visit.packageName) : null;
  if (visit.serviceType === "meal_prep") {
    if (quote && body.priceCents !== quote.totalCents) return NextResponse.json({ error: "Confirm the service quote before scheduling." }, { status: 400 });
    const error = validateMealPrepVisit(visit, await getCookbook());
    if (error) return NextResponse.json({ error }, { status: 400 });
  }

  const dates = weeklyDates(visit.serviceDate, Number(body.repeatWeeks) || 1);
  const seriesId = dates.length > 1 ? crypto.randomUUID() : "";
  const created = [];
  const conflicts: Record<string, Awaited<ReturnType<typeof conflictsFor>>> = {};
  for (const date of dates) {
    const one = { ...visit, serviceDate: date };
    const clash = await conflictsFor(one);
    if (clash.length) conflicts[date] = clash;
    created.push(await createEvent(owner.email, one, seriesId));
  }
  if (visit.inquiryId) await markInquiryBooked(visit.inquiryId).catch(() => {});
  if (body.notify !== false) await notifyVisitChange(created[0], null, created.length).catch(() => {});
  return NextResponse.json({ visits: created, conflicts }, { status: 201 });
}

/** Update only the fields sent. */
export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (isCrossSiteRequest(request)) return forbidden();
  if (!(await requireStaffRole("admin"))) return forbidden();
  const id = Number(body.id);
  const before = Number.isInteger(id) && id > 0 ? await getEvent(id) : null;
  if (!before) return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  const { id: _id, notify, ...fields } = body;
  const parsed = parseVisit(fields, { partial: true });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const merged = { ...before, ...parsed.visit };
  if (merged.endTime && merged.endTime <= merged.startTime) {
    return NextResponse.json({ error: "The end time has to be after the start time." }, { status: 400 });
  }
  if (before.status === "completed" && parsed.visit.status && parsed.visit.status !== "completed") {
    return NextResponse.json({ error: "This visit is already completed." }, { status: 409 });
  }
  const quote = merged.serviceType === "meal_prep" ? bookedMealPrepFromName(merged.packageName) : null;
  const financialFields = ["serviceType", "packageName", "dishes", "priceCents", "customerEmail"] as const;
  const financialChange = financialFields.some(key => JSON.stringify(before[key]) !== JSON.stringify(merged[key]));
  if (financialChange && before.status === "completed") return NextResponse.json({ error: "Completed visit billing details are locked." }, { status: 409 });
  if (financialChange && before.requestId) return NextResponse.json({ error: "Use the customer's change request to revise a booked menu or price." }, { status: 409 });
  if (bookedMealPrepFromName(before.packageName) && !quote) return NextResponse.json({ error: "A meal prep quote cannot be switched to another pricing model." }, { status: 400 });
  if (merged.serviceType === "meal_prep" && (financialChange || quote)) {
    if (quote && financialChange) {
      if (body.priceCents !== quote.totalCents) return NextResponse.json({ error: "Confirm the updated service quote before saving." }, { status: 400 });
      merged.priceCents = parsed.visit.priceCents = quote.totalCents;
    }
    const error = validateMealPrepVisit(merged, await getCookbook());
    if (error) return NextResponse.json({ error }, { status: 400 });
  }
  const after = await patchEvent(id, parsed.visit, before.updatedAt);
  if (!after) return NextResponse.json({ error: "The visit changed. Refresh and try again." }, { status: 409 });
  const conflicts = await conflictsFor(merged);
  if (notify !== false && after) await notifyVisitChange(after, before).catch(() => {});
  return NextResponse.json({ visit: after, conflicts });
}

/** Legacy full-save from older screens: treated as a PATCH of every field sent. */
export const PUT = PATCH;

export async function DELETE(request: Request) {
  if (isCrossSiteRequest(request)) return forbidden();
  if (!(await requireStaffRole("admin"))) return forbidden();
  const id = Number(new URL(request.url).searchParams.get("id"));
  const result = Number.isInteger(id) && id > 0 ? await deleteEvent(id) : "missing";
  if (result === "missing") return NextResponse.json({ error: "Visit not found" }, { status: 404 });
  if (result === "has-history") {
    return NextResponse.json(
      { error: "This visit has time, photos or payments recorded, so it can't be deleted. Set it to Cancelled instead." },
      { status: 409 },
    );
  }
  return NextResponse.json({ ok: true });
}
