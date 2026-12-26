import type { GroceryItem } from "./grocery-list";

export type ShoppingProgress = {
  signature: string;
  checked: Record<string, boolean>;
  missingPantry: Record<string, boolean>;
};

export function shoppingSignature(serviceDate: string, dishes: readonly {title: string; portions: number; ingredients: string[]}[], groceries: readonly GroceryItem[]) {
  // No customer identity or mutable work-clock timestamp: changes to what is
  // actually being purchased invalidate checks, not simply starting a timer.
  return JSON.stringify([serviceDate, dishes.map(d => [d.title, d.portions, d.ingredients]), groceries.map(g => [g.key, g.quantity, g.unit, !!g.onHand])]);
}

export function currentShoppingProgress(value: ShoppingProgress | undefined, signature: string): ShoppingProgress {
  return value?.signature === signature && value.checked && value.missingPantry
    ? value : { signature, checked: {}, missingPantry: {} };
}

export function shoppingNeeds(groceries: readonly GroceryItem[], missing: Record<string, boolean>) {
  return groceries.map(item => ({ ...item, onHand: Boolean(item.onHand && !missing[item.key]) }));
}

export const canWorkVisit = (job: { chefResponse?: string; status: string }) =>
  job.chefResponse === "accepted" && ["scheduled", "confirmed", "shopping", "in-progress"].includes(job.status);

/** ISO civil day arithmetic independent of browser zone, DST, and locale. */
export function addCalendarDays(value: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) return "";
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}
export function validPreparedDate(value: string) {
  return Boolean(addCalendarDays(value,0));
}
export function calendarDateLabel(value: string, options: Intl.DateTimeFormatOptions = {month:"short",day:"numeric",year:"numeric"}) {
  return validPreparedDate(value) ? new Date(value+"T00:00:00Z").toLocaleDateString("en-US", {...options,timeZone:"UTC"}) : "Invalid date";
}

/** Existing Driftline workflow: seafood 2 days, other cooked dishes 4.
 * Unknown recipe allergens/seafood receive conservative 2-day default pending review.
 */
export function labelMaxDays(dish: {title:string;allergens:string[];allergensKnown?:boolean}) {
  return dish.allergensKnown !== true || /\b(fish|shellfish|crustacean|mollusk|mollusc|seafood|salmon|shrimp|scallop|clams?|oyster|crab|lobster|halibut|cod|tuna|trout|mussels?|prawns?)\b/i.test([dish.title,...dish.allergens].join(" ")) ? 2 : 4;
}
export function labelUseBy(prepared:string,dish:{title:string;allergens:string[];allergensKnown?:boolean},days?:number) {
  return addCalendarDays(prepared,Math.min(labelMaxDays(dish),Math.max(0,Number.isInteger(days)?days!:labelMaxDays(dish))));
}
