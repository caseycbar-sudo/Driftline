/**
 * Pure billing rules, kept free of Worker imports so they can be unit tested.
 */

import { bookedMealPrepFromName } from "./pricing-core.ts";

export type SquareEnvironment = "sandbox" | "production";

/**
 * Grocery totals above this are held for the owner to approve before the card
 * is charged. A typo (an extra zero) on the chef's phone should never reach a
 * customer's card on its own.
 */
export const GROCERY_REVIEW_CENTS = 25_000;
export const MAX_GROCERY_CENTS = 200_000;

/**
 * Strict dollars-and-cents parser for amounts typed by people: "84.62",
 * "$1,084.62", "0". Rejects anything Number() would accept but a person would
 * not mean, such as "1e3", "0x10", "Infinity", " " or "12.345".
 */
export function parseMoneyCents(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const text = String(raw).trim().replace(/^\$\s*/, "");
  if (!/^(\d{1,3}(,\d{3})+|\d{1,7})(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replace(/,/g, "").split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** The idempotency key for the next attempt after a definite decline: visit-12-1 becomes visit-12-2. */
export function nextVisitChargeKey(scheduleEventId: number, currentKey: string): string {
  const attempt = Number(currentKey.split("-").pop()) || 1;
  return `visit-${scheduleEventId}-${attempt + 1}`;
}

/**
 * True only when Square clearly refused the request, so no money moved and a
 * new idempotency key is safe. 429 and 5xx are unknown. IDEMPOTENCY_KEY_REUSED
 * means Square already has a request under this key (possibly a completed
 * charge), so it is unknown too, never a decline.
 */
export function isDefiniteSquareRefusal(status: number, code: string | undefined): boolean {
  if (code === "IDEMPOTENCY_KEY_REUSED" || code === "CONFLICT") return false;
  return status >= 400 && status < 500 && status !== 429;
}

/**
 * Reads SQUARE_ENVIRONMENT. Anything other than exactly "sandbox" or
 * "production" returns null, so a typo switches card payments off instead of
 * quietly pointing production at the test system (or the reverse).
 */
export function parseSquareEnvironment(raw: string | undefined): SquareEnvironment | null {
  const value = (raw || "").trim();
  return value === "sandbox" || value === "production" ? value : null;
}

/** Square payment states that mean money moved or may still move. */
export const LIVE_SQUARE_PAYMENT = new Set(["COMPLETED", "APPROVED", "PENDING"]);


/** A new booking uses its booked dimensions and includes only the actual grocery receipt. */
export function bookedMealPrepCharge(packageName: string, priceCents: number, groceryCents: number) {
  const quote = bookedMealPrepFromName(packageName);
  if (!quote || quote.totalCents !== priceCents || !Number.isSafeInteger(groceryCents) || groceryCents < 0 || groceryCents > MAX_GROCERY_CENTS) return null;
  return { serviceCents: quote.totalCents, groceryCents, amountCents: quote.totalCents + groceryCents };
}

/** A retry must preserve both the original amount and its accounting split. */
export function matchesVisitCharge(payment: { serviceCents: number; groceryCents: number; amountCents: number }, expected: { serviceCents: number; groceryCents: number }) {
  return payment.serviceCents === expected.serviceCents && payment.groceryCents === expected.groceryCents && payment.amountCents === expected.serviceCents + expected.groceryCents;
}

/** Provider identity and exact money must match the frozen billing attempt; missing data is not proof of payment. */
export function squareMoneyMatches(value:{amount:number;currency:string}|undefined,amountCents:number){return Boolean(value&&Number.isSafeInteger(value.amount)&&value.amount===amountCents&&value.currency==="USD")}
export type SettlementPayment={id:string;status:string;location_id?:string;customer_id?:string;reference_id?:string;order_id?:string;amount_money?:{amount:number;currency:string};total_money?:{amount:number;currency:string}};
export function verifiedSquareCharge(p:SettlementPayment|undefined,expected:{locationId:string;customerId:string;referenceId:string;amountCents:number;paymentId?:string}){
  return Boolean(p?.id&&expected.locationId&&expected.customerId&&p.location_id===expected.locationId&&p.customer_id===expected.customerId&&p.reference_id===expected.referenceId&&(!expected.paymentId||p.id===expected.paymentId)&&squareMoneyMatches(p.amount_money,expected.amountCents)&&squareMoneyMatches(p.total_money,expected.amountCents));
}
export function verifiedSquareOrderPayment(p:SettlementPayment|undefined,expected:{locationId:string;orderId:string;paymentId:string;amountCents:number}){
  return Boolean(p?.id&&expected.locationId&&expected.orderId&&expected.paymentId&&p.id===expected.paymentId&&p.order_id===expected.orderId&&p.location_id===expected.locationId&&squareMoneyMatches(p.amount_money,expected.amountCents)&&squareMoneyMatches(p.total_money,expected.amountCents));
}
