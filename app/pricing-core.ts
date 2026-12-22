/**
 * Driftline's prices: one place that feeds the public pages, the chef app's
 * portion counts, and customer charges. The owner edits them from the dashboard.
 * Pure module (no imports) so it can be unit tested.
 */
export type MealPrepPackage = { name: string; portions: number; priceCents: number; note: string; featured: boolean };
/** A price per portion that dishes are grouped into (for example Everyday, Premium, Dessert). */
export type DishTier = { key: string; name: string; perPortionCents: number };
/**
 * Menu pricing: a visit fee plus a price per portion for each dish, with groceries included.
 * Off until the owner switches it on; the packages above keep working until then.
 */
export type MenuPricing = {
  enabled: boolean;
  /** Covers shopping, cooking, labeling, cleanup and travel for a visit with the minimum number of entrées. */
  visitFeeCents: number;
  /** Added to the visit fee for each entrée past the minimum, since more dishes take more cooking time. */
  extraEntreeCents: number;
  /** The first tier is the default for any dish without a tier of its own. */
  tiers: DishTier[];
  /** Lower-cased cookbook category to tier key. */
  categoryTier: Record<string, string>;
  /** Cookbook recipe id (as text) to tier key; wins over the category. */
  dishTier: Record<string, string>;
};
export type Pricing = {
  mealPrep: MealPrepPackage[];
  menu: MenuPricing;
  /** Flat charge per meal prep visit for the chef's own spices, oil, salt and pepper. */
  pantryKitCents: number;
  privateChef: { perGuestCents: number; minGuests: number; smallTableMinCents: number };
};

export const DEFAULT_PRICING: Pricing = {
  mealPrep: [
    { name: "Essential", portions: 6, priceCents: 17500, note: "A lighter weekly reset", featured: false },
    { name: "Classic", portions: 8, priceCents: 19500, note: "Our most flexible starter", featured: false },
    { name: "Weekly", portions: 12, priceCents: 23500, note: "A full week made easier", featured: true },
    { name: "Couples", portions: 16, priceCents: 28500, note: "More variety for two", featured: false },
    { name: "Household", portions: 20, priceCents: 32500, note: "Reliable family coverage", featured: false },
    { name: "Family", portions: 24, priceCents: 36500, note: "Plenty for a busy household", featured: false },
    { name: "Large Family", portions: 32, priceCents: 44500, note: "The most meals per visit", featured: false },
  ],
  menu: {
    enabled: false,
    visitFeeCents: 16000,
    extraEntreeCents: 2000,
    tiers: [
      { key: "everyday", name: "Everyday", perPortionCents: 800 },
      { key: "premium", name: "Premium", perPortionCents: 1200 },
      { key: "dessert", name: "Dessert", perPortionCents: 600 },
    ],
    categoryTier: { "beef, pork & lamb": "premium", seafood: "premium", desserts: "dessert" },
    dishTier: {},
  },
  pantryKitCents: 900,
  privateChef: { perGuestCents: 17500, minGuests: 6, smallTableMinCents: 105000 },
};

/** The package name a menu-priced request carries. The chef and billing read the household size from it. */
export const menuPackageName = (people: number) => `Menu for ${people}`;
export function menuPeopleFromName(name: string): number | null {
  const m = /^Menu for (\d{1,2})$/.exec(String(name ?? "").trim());
  return m ? Number(m[1]) : null;
}

const MAX_TIERS = 6;
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

/** Menu prices sent from the dashboard (dollars in, cents out). */
function parseMenu(input: unknown, current: MenuPricing): { ok: true; menu: MenuPricing } | { ok: false; error: string } {
  const m = (input ?? {}) as Record<string, unknown>;
  const visitFeeCents = dollarsToCents(m.visitFee);
  const extraEntreeCents = dollarsToCents(m.extraEntree);
  if (!Number.isFinite(visitFeeCents) || visitFeeCents < 0 || visitFeeCents > 200000) return { ok: false, error: "Visit fee must be $0 to $2,000." };
  if (!Number.isFinite(extraEntreeCents) || extraEntreeCents < 0 || extraEntreeCents > 50000) return { ok: false, error: "Extra dish fee must be $0 to $500." };
  const rawTiers = Array.isArray(m.tiers) ? (m.tiers as Record<string, unknown>[]) : [];
  if (rawTiers.length < 1 || rawTiers.length > MAX_TIERS) return { ok: false, error: `Keep between 1 and ${MAX_TIERS} dish price tiers.` };
  const tiers: DishTier[] = [];
  for (const raw of rawTiers) {
    const name = text(raw.name, 30);
    if (!name) return { ok: false, error: "Every dish tier needs a name." };
    const perPortionCents = dollarsToCents(raw.perPortion);
    if (!Number.isFinite(perPortionCents) || perPortionCents < 0 || perPortionCents > 20000) return { ok: false, error: `${name}: price per portion must be $0 to $200.` };
    const key = slug(text(raw.key, 30)) || slug(name) || `tier-${tiers.length + 1}`;
    if (tiers.some((t) => t.key === key || t.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `"${name}" is listed twice.` };
    tiers.push({ key, name, perPortionCents });
  }
  const keys = new Set(tiers.map((t) => t.key));
  const categoryTier: Record<string, string> = {};
  for (const [category, key] of Object.entries((m.categoryTier ?? current.categoryTier) as Record<string, unknown>)) {
    const c = text(category, 40).toLowerCase();
    if (c && keys.has(String(key))) categoryTier[c] = String(key);
  }
  const dishTier: Record<string, string> = {};
  for (const [id, key] of Object.entries((m.dishTier ?? current.dishTier) as Record<string, unknown>)) {
    if (/^\d{1,9}$/.test(id) && keys.has(String(key))) dishTier[id] = String(key);
  }
  return { ok: true, menu: { enabled: m.enabled === true, visitFeeCents, extraEntreeCents, tiers, categoryTier, dishTier } };
}

/** Stored menu settings, or null when missing or broken. */
function readMenu(v: unknown): MenuPricing | null {
  const m = v as MenuPricing | undefined;
  if (!m || typeof m !== "object" || !Array.isArray(m.tiers) || !m.tiers.length) return null;
  const ok = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
  if (!ok(m.visitFeeCents) || !ok(m.extraEntreeCents) || !m.tiers.every((t) => t && typeof t.key === "string" && typeof t.name === "string" && ok(t.perPortionCents))) return null;
  return { enabled: m.enabled === true, visitFeeCents: m.visitFeeCents, extraEntreeCents: m.extraEntreeCents, tiers: m.tiers, categoryTier: m.categoryTier ?? {}, dishTier: m.dishTier ?? {} };
}

const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const dollarsToCents = (v: unknown) => Math.round(Number(v) * 100);

/** Validate prices sent from the dashboard (dollars in, cents out). */
export function parsePricing(input: unknown, current: Pricing = DEFAULT_PRICING): { ok: true; pricing: Pricing } | { ok: false; error: string } {
  const b = (input ?? {}) as Record<string, unknown>;
  const rawPackages = Array.isArray(b.mealPrep) ? b.mealPrep : [];
  if (rawPackages.length < 1 || rawPackages.length > 8) return { ok: false, error: "Keep between 1 and 8 meal prep packages." };
  const mealPrep: MealPrepPackage[] = [];
  for (const raw of rawPackages as Record<string, unknown>[]) {
    const name = text(raw.name, 30);
    const portions = Math.round(Number(raw.portions));
    const priceCents = dollarsToCents(raw.price);
    if (!name) return { ok: false, error: "Every package needs a name." };
    if (mealPrep.some((p) => p.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `"${name}" is listed twice.` };
    if (!Number.isInteger(portions) || portions < 1 || portions > 100) return { ok: false, error: `${name}: portions must be 1 to 100.` };
    if (!Number.isFinite(priceCents) || priceCents < 100 || priceCents > 500000) return { ok: false, error: `${name}: price must be $1 to $5,000.` };
    mealPrep.push({ name, portions, priceCents, note: text(raw.note, 60), featured: Boolean(raw.featured) });
  }
  if (mealPrep.filter((p) => p.featured).length > 1) return { ok: false, error: "Only one package can be marked most popular." };
  const pc = (b.privateChef ?? {}) as Record<string, unknown>;
  const perGuestCents = dollarsToCents(pc.perGuest);
  const minGuests = Math.round(Number(pc.minGuests));
  const smallTableMinCents = dollarsToCents(pc.smallTableMin);
  if (!Number.isFinite(perGuestCents) || perGuestCents < 1000 || perGuestCents > 200000) return { ok: false, error: "Private chef price per guest must be $10 to $2,000." };
  if (!Number.isInteger(minGuests) || minGuests < 1 || minGuests > 50) return { ok: false, error: "Minimum guests must be 1 to 50." };
  if (!Number.isFinite(smallTableMinCents) || smallTableMinCents < 0 || smallTableMinCents > 2000000) return { ok: false, error: "Small-table minimum must be $0 to $20,000." };
  const pantryKitCents = b.pantryKit === undefined || b.pantryKit === "" ? DEFAULT_PRICING.pantryKitCents : dollarsToCents(b.pantryKit);
  if (!Number.isFinite(pantryKitCents) || pantryKitCents < 0 || pantryKitCents > 10000) return { ok: false, error: "Pantry kit must be $0 to $100." };
  // An older dashboard page that doesn't send menu prices leaves the saved ones alone.
  let menu = current.menu;
  if (b.menu !== undefined) {
    const parsedMenu = parseMenu(b.menu, current.menu);
    if (!parsedMenu.ok) return parsedMenu;
    menu = parsedMenu.menu;
  }
  return { ok: true, pricing: { mealPrep, menu, pantryKitCents, privateChef: { perGuestCents, minGuests, smallTableMinCents } } };
}

/** Stored JSON back to Pricing, falling back to defaults for anything missing or broken. */
export function readPricing(json: string | null | undefined): Pricing {
  if (!json) return DEFAULT_PRICING;
  try {
    const v = JSON.parse(json) as Pricing;
    if (!Array.isArray(v.mealPrep) || !v.mealPrep.length || !v.privateChef) return DEFAULT_PRICING;
    // Prices saved before the pantry kit existed don't have it.
    // Prices saved before menu pricing existed don't have it; it stays off.
    return { ...v, menu: readMenu(v.menu) ?? DEFAULT_PRICING.menu, pantryKitCents: typeof v.pantryKitCents === "number" ? v.pantryKitCents : DEFAULT_PRICING.pantryKitCents };
  } catch {
    return DEFAULT_PRICING;
  }
}

export const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function findPackage(pricing: Pricing, name: string) {
  return pricing.mealPrep.find((p) => p.name.toLowerCase() === name.trim().toLowerCase()) ?? null;
}
export const lowestMealPrepCents = (p: Pricing) => Math.min(...p.mealPrep.map((x) => x.priceCents));

/** Service fee only. Groceries are separate; all meals serve the same people. */
export type MealPrepServiceQuote = {
  meals: number;
  people: number;
  baseCents: number;
  additionalMealsCents: number;
  additionalPeopleCents: number;
  totalCents: number;
};

export function quoteMealPrepService(meals: number, people: number): MealPrepServiceQuote | null {
  if (!Number.isSafeInteger(meals) || meals < 2 || !Number.isSafeInteger(people) || people < 2) return null;
  const baseCents = 20000;
  const additionalMealsCents = (meals - 2) * 5000;
  const additionalPeopleCents = (people - 2) * meals * 1000;
  const totalCents = baseCents + additionalMealsCents + additionalPeopleCents;
  if (!Number.isSafeInteger(totalCents)) return null;
  return { meals, people, baseCents, additionalMealsCents, additionalPeopleCents, totalCents };
}

/** Booking limits retain the existing five-meal and eight-person visit capacity. */
export const MIN_MEALS = 2;
export const MAX_MEALS = 5;
export const MIN_MEAL_PEOPLE = 2;
export const MAX_MEAL_PEOPLE = 8;

export function quoteBookedMealPrep(meals: number, people: number) {
  if (meals > MAX_MEALS || people > MAX_MEAL_PEOPLE) return null;
  const quote = quoteMealPrepService(meals, people);
  return quote ? { ...quote, packageName: `${meals} meals for ${people}`, portions: meals * people } : null;
}

/** New service bookings carry their dimensions through the existing schedule fields. */
export function bookedMealPrepFromName(name: string) {
  const match = /^(\d+) meals for (\d+)$/.exec(name);
  return match ? quoteBookedMealPrep(Number(match[1]), Number(match[2])) : null;
}

/** Preserve calculator dimensions through sign-in and into the dish picker. */
export function mealPrepPlanPath(meals: number, people: number) {
  const quote = quoteBookedMealPrep(meals, people);
  return quote ? `/account/plan?meals=${quote.meals}&people=${quote.people}` : "/account/plan";
}
