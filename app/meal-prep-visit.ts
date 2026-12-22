import { bookedMealPrepFromName, dollars } from "./pricing-core.ts";

type MenuRecipe = { title: string; category: string; side?: string };
type VisitQuote = { serviceType: string; packageName: string; dishes: string[]; priceCents: number };

/** Only known meal-prep recipes can establish the number of entrées in a quote. */
export function validateMealPrepVisit(visit: VisitQuote, recipes: MenuRecipe[]) {
  const quote = bookedMealPrepFromName(visit.packageName);
  if (!quote) return "Choose a meal and people count for this meal prep visit.";
  const selected = visit.dishes.map(title => recipes.find(r => r.title === title && (!r.side || r.side === "meal-prep")));
  if (selected.some(r => !r) || new Set(visit.dishes).size !== visit.dishes.length) return "Choose distinct dishes from the meal prep cookbook.";
  const desserts = selected.filter(r => r?.category.trim().toLowerCase() === "desserts").length;
  if (desserts > 1 || selected.length - desserts !== quote.meals) return `Select exactly ${quote.meals} entrées and up to one optional dessert for the ${dollars(quote.totalCents)} service quote.`;
  if (visit.priceCents !== quote.totalCents) return `Confirm the service quote of ${dollars(quote.totalCents)} plus actual groceries.`;
  return null;
}
