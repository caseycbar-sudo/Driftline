import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./index";
import { billingProfiles, payments } from "./schema";

export type PaymentRow = typeof payments.$inferSelect;
export type BillingProfile = typeof billingProfiles.$inferSelect;

const now = () => new Date().toISOString();

export async function getBillingProfile(email: string) {
  const rows = await getDb().select().from(billingProfiles).where(eq(billingProfiles.email, email.toLowerCase())).limit(1);
  return rows[0] ?? null;
}

export async function saveBillingProfile(profile: Omit<BillingProfile, "updatedAt">) {
  const row = { ...profile, email: profile.email.toLowerCase(), updatedAt: now() };
  await getDb()
    .insert(billingProfiles)
    .values(row)
    .onConflictDoUpdate({ target: billingProfiles.email, set: { ...row } });
  return row;
}

export async function setBillingEnvironment(email: string, environment: string) {
  await getDb().update(billingProfiles).set({ environment, updatedAt: now() }).where(eq(billingProfiles.email, email.toLowerCase()));
}

export async function clearSavedCard(email: string) {
  await getDb()
    .update(billingProfiles)
    .set({ cardId: "", cardBrand: "", cardLast4: "", cardExpMonth: 0, cardExpYear: 0, autopayConsentAt: "", updatedAt: now() })
    .where(eq(billingProfiles.email, email.toLowerCase()));
}

export async function getPayment(id: number) {
  const rows = await getDb().select().from(payments).where(eq(payments.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getVisitCharge(scheduleEventId: number) {
  const rows = await getDb()
    .select()
    .from(payments)
    .where(and(eq(payments.scheduleEventId, scheduleEventId), eq(payments.kind, "visit_charge")))
    .limit(1);
  return rows[0] ?? null;
}

/** Creates the one visit-charge row for a visit, or returns the existing one. */
export async function upsertVisitCharge(input: {
  scheduleEventId: number;
  customerEmail: string;
  description: string;
  serviceCents: number;
  groceryCents: number;
  environment: string;
  /** "review" holds the charge until the owner approves it. */
  status: "pending" | "review";
}) {
  const existing = await getVisitCharge(input.scheduleEventId);
  if (existing) return existing;
  const t = now();
  const [row] = await getDb()
    .insert(payments)
    .values({
      ...input,
      customerEmail: input.customerEmail.toLowerCase(),
      kind: "visit_charge",
      amountCents: input.serviceCents + input.groceryCents,
      idempotencyKey: `visit-${input.scheduleEventId}-1`,
      createdBy: "system",
      createdAt: t,
      updatedAt: t,
    })
    .onConflictDoNothing()
    .returning();
  return row ?? (await getVisitCharge(input.scheduleEventId))!;
}

/**
 * Atomically move a payment from one of `from` to `to`. Returns false when
 * another request got there first, which is what stops double charging.
 */
export async function claimPayment(id: number, from: string[], to: string, patch: Partial<PaymentRow> = {}, expectedUpdatedAt?: string) {
  const rows = await getDb()
    .update(payments)
    .set({ ...patch, status: to, updatedAt: expectedUpdatedAt ? new Date(Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)).toISOString() : now() })
    .where(and(eq(payments.id, id), inArray(payments.status, from), expectedUpdatedAt === undefined ? undefined : eq(payments.updatedAt, expectedUpdatedAt)))
    .returning();
  return rows[0] ?? null;
}

export async function updatePayment(id: number, patch: Partial<PaymentRow>) {
  await getDb()
    .update(payments)
    .set({ ...patch, updatedAt: now() })
    .where(eq(payments.id, id));
  return getPayment(id);
}

export async function createPayLinkRow(input: {
  customerEmail: string;
  description: string;
  amountCents: number;
  serviceCents: number;
  groceryCents: number;
  scheduleEventId: number;
  createdBy: string;
  environment: string;
}) {
  const t = now();
  // One active/in-flight link per visit. The conditional insert is atomic in D1.
  const key = `link-${crypto.randomUUID()}`;
  const db = getDb();
  await db.run(sql`INSERT INTO payments
    (customer_email, description, amount_cents, service_cents, grocery_cents, schedule_event_id, created_by, environment, kind, status, idempotency_key, created_at, updated_at)
    SELECT ${input.customerEmail.toLowerCase()}, ${input.description}, ${input.amountCents}, ${input.serviceCents}, ${input.groceryCents}, ${input.scheduleEventId}, ${input.createdBy}, ${input.environment}, 'pay_link', 'pending', ${key}, ${t}, ${t}
    WHERE ${input.scheduleEventId} = 0 OR NOT EXISTS (
      SELECT 1 FROM payments WHERE schedule_event_id = ${input.scheduleEventId} AND kind = 'pay_link'
      AND status IN ('pending', 'unknown', 'link_sent', 'paid')
    )`);
  const [row] = await db.select().from(payments).where(eq(payments.idempotencyKey, key)).limit(1);
  return row;
}

export async function findPaymentByOrderId(orderId: string) {
  const rows = await getDb().select().from(payments).where(eq(payments.squareOrderId, orderId)).limit(1);
  return rows[0] ?? null;
}

export async function listPayments(limit = 200) {
  return getDb().select().from(payments).orderBy(desc(payments.createdAt)).limit(limit);
}

export async function listPaymentsForCustomer(email: string) {
  return getDb()
    .select()
    .from(payments)
    .where(eq(payments.customerEmail, email.toLowerCase()))
    .orderBy(desc(payments.createdAt))
    .limit(50);
}

/** Visit charges waiting on a saved card, for when the customer adds one. */
export async function listPendingVisitCharges(email: string) {
  return getDb()
    .select()
    .from(payments)
    .where(and(eq(payments.customerEmail, email.toLowerCase()), eq(payments.kind, "visit_charge"), inArray(payments.status, ["pending"])));
}

export async function listPaymentsForEvent(scheduleEventId: number) {
  return getDb().select().from(payments).where(eq(payments.scheduleEventId, scheduleEventId));
}

/**
 * Completed meal prep visits with a customer account and nothing billing them:
 * the safety net for anything that slipped through (e.g. the request was cut
 * off right after the chef finished, or the owner marked it completed by hand).
 * A pay link that Square never created doesn't count as billing. A cancelled
 * row does: that was the owner's call.
 */
export async function listUnbilledVisits(sinceDate: string) {
  const result = await getDb().$client
    .prepare(
      `SELECT s.id, s.service_date, s.household, s.customer_email, s.package_name, s.grocery_cents
       FROM schedule_events s
       WHERE s.status = 'completed' AND s.service_type = 'meal_prep' AND s.customer_email != '' AND s.service_date >= ?
         AND NOT EXISTS (
           SELECT 1 FROM payments p
           WHERE p.schedule_event_id = s.id AND NOT (p.kind = 'pay_link' AND p.status IN ('pending', 'failed'))
         )
       ORDER BY s.service_date DESC LIMIT 50`,
    )
    .bind(sinceDate)
    .all<Record<string, unknown>>();
  return result.results.map((r) => ({
    id: Number(r.id),
    serviceDate: String(r.service_date),
    household: String(r.household),
    customerEmail: String(r.customer_email),
    packageName: String(r.package_name),
    groceryCents: Number(r.grocery_cents ?? 0),
  }));
}

/** Separate notification CAS: never mutate a money-state version just to record a mail delivery attempt. */
export type PaymentNoticeKind="receipt"|"invoice";
export async function claimPaymentNotice(id:number,kind:PaymentNoticeKind){
  const state=kind==="receipt"?"receipt_notice_state":"invoice_notice_state",at=kind==="receipt"?"receipt_notice_at":"invoice_notice_at",status=kind==="receipt"?"paid":"link_sent";
  const claimTime=now();const result=await getDb().$client.prepare(`UPDATE payments SET ${state}='sending',${at}=? WHERE id=? AND kind=? AND status=? AND ${state}='pending'`).bind(claimTime,id,kind==="receipt"?"visit_charge":"pay_link",status).run();
  if(!result.meta.changes)return null;const payment=await getPayment(id);return payment?{payment,claimTime}:null;
}
export async function finishPaymentNotice(id:number,kind:PaymentNoticeKind,claimTime:string,accepted:boolean){
  const state=kind==="receipt"?"receipt_notice_state":"invoice_notice_state",at=kind==="receipt"?"receipt_notice_at":"invoice_notice_at";
  await getDb().$client.prepare(`UPDATE payments SET ${state}=?,${at}=? WHERE id=? AND ${state}='sending' AND ${at}=?`).bind(accepted?"accepted":"unknown",now(),id,claimTime).run();
}
