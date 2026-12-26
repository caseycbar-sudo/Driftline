/**
 * Rules for a customer's meal prep session request, shared by the customer
 * pages, the admin inbox and the server. Pure functions only (no database or
 * framework imports) so they can be unit tested.
 */
import { quoteBookedMealPrep, MIN_MEALS } from "./pricing-core.ts";
import type { DishTier, MealPrepPackage, Pricing } from "./pricing-core";

/** Every meal prep plan is 2 to 5 entrées, plus 1 dessert (optional, and it doesn't change the price). */
export const MIN_ENTREES = MIN_MEALS;
const LEGACY_MIN_ENTREES = 3;
export const MAX_ENTREES = 5;
export const MAX_DESSERTS = 1;
/** Most dishes in one request: the entrées plus the dessert. */
export const MAX_ITEMS = MAX_ENTREES + MAX_DESSERTS;
export const DEFAULT_PEOPLE = 2;
/** The most people the plan picker offers, however many portions a package holds. */
export const MAX_PEOPLE = 8;
export const MIN_LEAD_HOURS = 48;
export const MAX_LEAD_DAYS = 60;
export const MAX_WINDOWS = 3;
export const MIN_WINDOW_MINUTES = 180;
/** A visit is planned for three hours; four is the most. */
export const VISIT_MINUTES = 180;
export const REQUEST_RESPONSE_HOURS = 24;

export const SERVICE_CITIES = ["Astoria", "Warrenton", "Gearhart", "Seaside", "Cannon Beach"] as const;
export const OUTSIDE_AREA = "Outside current area";

export const CANCELLATION_POLICY =
  "To cancel or reschedule, message Driftline from your account or call or text (503) 741-9630 at least 48 hours before your visit and there is no charge. For changes closer than that, call or text us and we'll work it out together. Groceries already bought for your visit are billed at cost.";

export const PRICE_COVERS =
  "The price is for the chef's time and skill. Groceries are billed separately at actual cost, with the receipt.";

export const REQUEST_STATUSES = ["requested", "change_requested", "needs_new_time", "awaiting_chef", "scheduled", "declined", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const STATUS_LABELS: Record<RequestStatus, string> = {
  requested: "Request received",
  change_requested: "Change requested",
  needs_new_time: "Needs a new time",
  awaiting_chef: "Request received",
  scheduled: "Scheduled",
  declined: "Couldn't be scheduled",
  cancelled: "Cancelled",
};

export type TimeWindow = { date: string; from: string; to: string };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const ZONE = "America/Los_Angeles";

export const inServiceArea = (city: string) => SERVICE_CITIES.some((c) => c.toLowerCase() === city.trim().toLowerCase());

/* ---------------------------------------------------------------- plans */

/** Each dish makes this many portions per person, so every extra person adds to the plan and the price. */
export const PORTIONS_PER_DISH_PER_PERSON = 2;

export const isDessertCategory = (category: string | undefined) => (category ?? "").trim().toLowerCase() === "desserts";

/** Why a menu can't be booked yet, in the customer's words, or null when it is fine. */
export function menuProblem(entrees: number, desserts: number): string | null {
  if (entrees < MIN_ENTREES) return `Pick at least ${MIN_ENTREES} entrées for your plan.`;
  if (entrees > MAX_ENTREES) return `A visit has up to ${MAX_ENTREES} entrées.`;
  if (desserts > MAX_DESSERTS) return `A visit has ${MAX_DESSERTS} dessert.`;
  return null;
}

/** Total portions a visit needs: entrées x people x portions per dish per person. The dessert is extra. */
export function portionsFor(items: number, people: number): number {
  return items * people * PORTIONS_PER_DISH_PER_PERSON;
}

/** The most people a customer can pick for this many entrées, so the portions stay inside the largest package. */
export function maxPeopleFor(items: number, pricing: Pricing): number {
  const cap = Math.max(...pricing.mealPrep.map((p) => p.portions));
  return Math.max(1, Math.min(MAX_PEOPLE, Math.floor(cap / (Math.max(1, items) * PORTIONS_PER_DISH_PER_PERSON))));
}

export type Plan = { package: MealPrepPackage; portionsNeeded: number };

/**
 * The plan for a menu of `items` entrées: the portions it needs (see PORTIONS_PER_DISH_PER_PERSON), in the smallest
 * package that holds them. Null until there are enough dishes.
 */
export function planFor(items: number, people: number, pricing: Pricing): Plan | null {
  if (!Number.isInteger(items) || items < LEGACY_MIN_ENTREES || items > MAX_ENTREES) return null;
  if (!Number.isInteger(people) || people < 1 || people > maxPeopleFor(items, pricing)) return null;
  const portionsNeeded = portionsFor(items, people);
  const pkg = [...pricing.mealPrep].sort((a, b) => a.portions - b.portions).find((p) => p.portions >= portionsNeeded);
  return pkg ? { package: pkg, portionsNeeded } : null;
}

/* ------------------------------------------------------ menu pricing */

export type MenuDish = { id: number; category: string };
export type MenuLine = { id: number; tier: string; portions: number; perPortionCents: number; totalCents: number };
export type MenuQuote = {
  people: number;
  entrees: number;
  portions: number;
  visitFeeCents: number;
  extraEntreeCents: number;
  lines: MenuLine[];
  totalCents: number;
};

/** The tier a dish is priced in: its own tier, else its category's, else the default (first) tier. */
export function tierFor(pricing: Pricing, dish: MenuDish): DishTier {
  const { tiers, dishTier, categoryTier } = pricing.menu;
  const key = dishTier[String(dish.id)] ?? categoryTier[dish.category.trim().toLowerCase()];
  return tiers.find((t) => t.key === key) ?? tiers[0];
}

/**
 * What a menu costs under menu pricing: the visit fee (plus a little for each entrée past the minimum)
 * plus every dish at its tier price for every portion. Groceries are inside those prices.
 * Null when the menu isn't a valid one (3 to 5 entrées, at most 1 dessert) or the household size is out of range.
 */
export function priceMenu(dishes: readonly MenuDish[], people: number, pricing: Pricing): MenuQuote | null {
  if (!Number.isInteger(people) || people < 1 || people > MAX_PEOPLE) return null;
  const desserts = dishes.filter((d) => isDessertCategory(d.category)).length;
  const entrees = dishes.length - desserts;
  if (entrees < LEGACY_MIN_ENTREES || menuProblem(entrees, desserts)) return null;
  const portionsEach = people * PORTIONS_PER_DISH_PER_PERSON;
  const lines = dishes.map((d) => {
    const tier = tierFor(pricing, d);
    return { id: d.id, tier: tier.key, portions: portionsEach, perPortionCents: tier.perPortionCents, totalCents: portionsEach * tier.perPortionCents };
  });
  const extraEntreeCents = Math.max(0, entrees - LEGACY_MIN_ENTREES) * pricing.menu.extraEntreeCents;
  const totalCents = pricing.menu.visitFeeCents + extraEntreeCents + lines.reduce((sum, l) => sum + l.totalCents, 0);
  return { people, entrees, portions: portionsEach * dishes.length, visitFeeCents: pricing.menu.visitFeeCents, extraEntreeCents, lines, totalCents };
}

/** A "from" price for the start page: the minimum menu (3 entrées) all in the default tier. */
export function menuStartingPrice(pricing: Pricing, people: number): { totalCents: number; portions: number } | null {
  if (!Number.isInteger(people) || people < 1 || people > MAX_PEOPLE) return null;
  const portions = LEGACY_MIN_ENTREES * people * PORTIONS_PER_DISH_PER_PERSON;
  return { portions, totalCents: pricing.menu.visitFeeCents + portions * pricing.menu.tiers[0].perPortionCents };
}

export type StartPick = { people: number; dishes: number; portions: number; pkg: MealPrepPackage };

/**
 * What the QR-code start page shows a household of this size: the package they would book with the
 * smallest menu. It uses planFor, so the start page never promises a price the plan builder won't show.
 */
export function startPick(packages: readonly MealPrepPackage[], people: number): StartPick | null {
  const plan = planFor(LEGACY_MIN_ENTREES, people, { mealPrep: [...packages] } as Pricing);
  return plan ? { people, dishes: LEGACY_MIN_ENTREES, portions: plan.portionsNeeded, pkg: plan.package } : null;
}

export const BUSINESS_PHONE = "(503) 741-9630";

/* ------------------------------------------------------- availability */

/** Preset time blocks customers can tap instead of typing times. Each is at least the 3 hour minimum. */
export const TIME_PRESETS = [
  { key: "morning", label: "Morning", sub: "8 to 12", from: "08:00", to: "12:00" },
  { key: "afternoon", label: "Afternoon", sub: "12 to 4", from: "12:00", to: "16:00" },
  { key: "evening", label: "Evening", sub: "4 to 8", from: "16:00", to: "20:00" },
] as const;

/**
 * Days a customer cannot pick: ones the owner blocked, plus any day where every active chef
 * already has a visit. `visitDates` holds one entry per visit (repeat a date once per visit).
 */
export function unavailableDates(blocked: readonly string[], visitDates: readonly string[], activeChefs: number): string[] {
  const out = new Set(blocked);
  if (activeChefs > 0) {
    const count = new Map<string, number>();
    for (const d of visitDates) count.set(d, (count.get(d) ?? 0) + 1);
    for (const [d, n] of count) if (n >= activeChefs) out.add(d);
  }
  return [...out].sort();
}

/** The owner blocks one day. */
export function parseBlockedDate(body: Record<string, unknown>, today: string): { ok: true; date: string; note: string } | { ok: false; error: string } {
  const date = String(body.date ?? "").trim();
  if (!isRealDate(date)) return { ok: false, error: "Pick a day on the calendar." };
  if (date < today) return { ok: false, error: "That day has already passed." };
  const note = String(body.note ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return { ok: true, date, note };
}

/* ---------------------------------------------------------------- time */

function zoneOffsetMinutes(utcMs: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: ZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - utcMs) / 60000);
}

/** The instant (ms since epoch) of a date and time on the Oregon clock. */
export function oregonInstant(date: string, time: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const naive = Date.UTC(y, m - 1, d, h, mi);
  let ms = naive - zoneOffsetMinutes(naive) * 60000;
  ms = naive - zoneOffsetMinutes(ms) * 60000;
  return ms;
}

/** Reject nonexistent or ambiguous overnight times instead of silently picking a DST occurrence. */
export function validOregonTime(date:string,time:string):boolean {
  if(!isRealDate(date)||!TIME.test(time)) return false;
  const instant=oregonInstant(date,time);
  const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const wanted=date+"T"+time;
  const render=(ms:number)=>{const p=Object.fromEntries(fmt.formatToParts(ms).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`};
  return render(instant)===wanted && render(instant-3600000)!==wanted && render(instant+3600000)!==wanted;
}

export function validOregonInterval(date:string,start:string,end:string):boolean {
  if(!validOregonTime(date,start)||!validOregonTime(date,end)||end<=start)return false;
  return oregonInstant(date,end)-oregonInstant(date,start)===(minutes(end)-minutes(start))*60000;
}

export function approvalInsideWindow(windows:readonly TimeWindow[],date:string,start:string,end:string,now=Date.now()):boolean {
  return validOregonInterval(date,start,end) && oregonInstant(date,start)>now && windows.some(w=>w.date===date&&w.from<=start&&w.to>=end);
}

const oregonDate = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/** The first date a visit can start on, given the 48 hour notice. */
export const earliestDate = (now = Date.now()) => oregonDate(now + MIN_LEAD_HOURS * 3_600_000);
/** The last date a visit can be requested for. */
export const latestDate = (now = Date.now()) => oregonDate(now + MAX_LEAD_DAYS * 86_400_000);

/** First day on the booking calendar: the first one where the Morning block still gives the required notice. */
export function firstBookableDate(now = Date.now()): string {
  const soonest = earliestDate(now);
  if (oregonInstant(soonest, TIME_PRESETS[0].from) >= now + MIN_LEAD_HOURS * 3_600_000) return soonest;
  return new Date(new Date(`${soonest}T12:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
}

export const hoursUntil = (date: string, time: string, now = Date.now()) => (oregonInstant(date, time || "00:00") - now) / 3_600_000;

/** True when a visit starts inside the free-cancellation window, so changes must go through a phone call. */
export const insideCancelWindow = (date: string, time: string, now = Date.now()) => hoursUntil(date, time, now) < MIN_LEAD_HOURS;

export function addMinutes(time: string, plus: number): string {
  const total = minutes(time) + plus;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/* ------------------------------------------------------------ requests */

const text = (value: unknown, max: number) =>
  String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

export function parseWindows(input: unknown, now = Date.now(), unavailable: readonly string[] = []): { ok: true; windows: TimeWindow[] } | { ok: false; error: string } {
  const raw = Array.isArray(input) ? input : [];
  if (raw.length < 1) return { ok: false, error: "Pick at least one day and time that works for you." };
  if (raw.length > MAX_WINDOWS) return { ok: false, error: `Offer up to ${MAX_WINDOWS} date ranges.` };
  const windows: TimeWindow[] = [];
  for (const item of raw as Record<string, unknown>[]) {
    const date = text(item?.date, 10),
      from = text(item?.from, 5),
      to = text(item?.to, 5);
    if (!isRealDate(date)) return { ok: false, error: "Pick a valid date for each range." };
    if (!validOregonInterval(date,from,to)) return { ok: false, error: "Pick a valid same-day start and end time for each range." };
    if (minutes(to) - minutes(from) < MIN_WINDOW_MINUTES) return { ok: false, error: "Each range needs at least 3 hours, so your chef has room to cook." };
    if (oregonInstant(date, from) < now + MIN_LEAD_HOURS * 3_600_000) {
      return { ok: false, error: `We need at least 48 hours' notice. The earliest date is ${earliestDate(now)}.` };
    }
    if (date > latestDate(now)) return { ok: false, error: `We're booking up to ${MAX_LEAD_DAYS} days ahead. The latest date is ${latestDate(now)}.` };
    if (unavailable.includes(date)) return { ok: false, error: `We aren't taking visits on ${date}. Please pick another day, or call or text us at ${BUSINESS_PHONE}.` };
    if (windows.some((w) => w.date === date && w.from < to && from < w.to)) return { ok: false, error: "Two of your ranges overlap." };
    windows.push({ date, from, to });
  }
  windows.sort((a, b) => (a.date + a.from).localeCompare(b.date + b.from));
  return { ok: true, windows };
}

export type RequestInput = {
  recipeIds: number[];
  /** How many of recipeIds are entrées (the rest is the dessert). Sets the portions and price. */
  entrees: number;
  people: number;
  windows: TimeWindow[];
  /** Where the visit happens. Empty means the profile address. */
  address: string;
  city: string;
  accessNotes: string;
  kitchenNotes: string;
  acceptedPolicy: boolean;
};

/**
 * Validate what a customer sends when they request (or change) a session.
 * `dessertIds` are the cookbook's dessert recipes, so the menu can be split into entrées and a dessert.
 */
export function parseRequestInput(body: Record<string, unknown>, _pricing: Pricing, now = Date.now(), unavailable: readonly string[] = [], dessertIds: ReadonlySet<number> = new Set()): { ok: true; input: RequestInput; quote: NonNullable<ReturnType<typeof quoteBookedMealPrep>> } | { ok: false; error: string; field?: string } {
  const ids = Array.isArray(body.recipeIds) ? body.recipeIds : [];
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) return { ok: false, error: "Pick distinct valid recipes.", field: "menu" };
  const recipeIds = ids as number[];
  const desserts = recipeIds.filter((id) => dessertIds.has(id)).length;
  const entrees = recipeIds.length - desserts;
  const problem = menuProblem(entrees, desserts);
  if (problem) return { ok: false, error: problem, field: "menu" };
  const people = body.people as number;
  const quote = quoteBookedMealPrep(entrees, people);
  if (!quote) return { ok: false, error: "Choose a whole number of people from 2 to 8.", field: "people" };
  const city = text(body.city, 40);
  if (city && !inServiceArea(city)) {
    return { ok: false, error: "We don't cook in that area yet. Email us and we'll tell you when that changes.", field: "city" };
  }
  const windows = parseWindows(body.windows, now, unavailable);
  if (!windows.ok) return { ok: false, error: windows.error, field: "windows" };
  if (body.acceptedPolicy !== true) return { ok: false, error: "Please read and accept the cancellation policy.", field: "policy" };
  return {
    ok: true,
    quote,
    input: {
      recipeIds,
      entrees,
      people,
      windows: windows.windows,
      address: text(body.address, 240),
      city,
      accessNotes: text(body.accessNotes, 1000),
      kitchenNotes: text(body.kitchenNotes, 1000),
      acceptedPolicy: true,
    },
  };
}

/** What has to be true of a profile before a first request can be sent. */
export function profileGaps(profile: { fullName: string; phone: string; city: string; streetAddress: string; dietaryNeeds: string; noAllergies: boolean }): string[] {
  const gaps: string[] = [];
  if (!profile.fullName.trim()) gaps.push("your name");
  if (profile.phone.replace(/\D/g, "").length < 10) gaps.push("a phone number");
  if (!profile.streetAddress.trim()) gaps.push("your street address");
  if (!profile.city.trim()) gaps.push("your city");
  if (!profile.dietaryNeeds.trim() && !profile.noAllergies) gaps.push("your allergies (or confirm there are none)");
  return gaps;
}

/** Admin picks a block for a request. */
export function parseApproval(body: Record<string, unknown>): { ok: true; date: string; startTime: string; endTime: string; chefEmail: string } | { ok: false; error: string } {
  const date = text(body.date, 10),
    startTime = text(body.startTime, 5),
    chefEmail = text(body.chefEmail, 200).toLowerCase();
  if (!isRealDate(date)) return { ok: false, error: "Pick a day from the calendar." };
  if (!TIME.test(startTime)) return { ok: false, error: "Pick a start time." };
  const minutesLong = Math.round(Number(body.minutes) || VISIT_MINUTES);
  if (minutesLong < 60 || minutesLong > 240) return { ok: false, error: "A visit runs one to four hours." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(chefEmail)) return { ok: false, error: "Choose a chef." };
  const endTime = addMinutes(startTime, minutesLong);
  if (!validOregonInterval(date,startTime,endTime)) return { ok: false, error: "Pick a valid same-day visit time; it cannot cross midnight or a clock change." };
  return { ok: true, date, startTime, endTime, chefEmail };
}

/** Half-hour start times inside a window that leave room for a whole visit. */
export function startTimesIn(window: TimeWindow, visitMinutes = VISIT_MINUTES): string[] {
  const out: string[] = [];
  for (let t = minutes(window.from); t + visitMinutes <= minutes(window.to); t += 30) out.push(addMinutes("00:00", t));
  return out;
}

/** Whether the chef may see the full address and door codes yet: from the day before the visit. */
export function chefMaySeeAddress(serviceDate: string, today: string): boolean {
  const before = new Date(new Date(`${serviceDate}T12:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  return today >= before;
}

export const isOpenForCustomerChange = (status: string) => ["requested", "change_requested", "needs_new_time", "awaiting_chef", "scheduled"].includes(status);
