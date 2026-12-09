import MealPrepClient from "./MealPrepClient";
import { getPricing } from "../../db/pricing";
import { menuStartingPrice } from "../request-core";

// Prices come from the owner dashboard, so render per request.
export const dynamic = "force-dynamic";

export default async function MealPrepPage() {
  const pricing = await getPricing();
  const packages = pricing.mealPrep.map((p) => ({
    name: p.name,
    portions: p.portions,
    price: p.priceCents / 100,
    note: p.note,
    featured: p.featured,
  }));
  const menu = pricing.menu.enabled
    ? {
        visitFeeCents: pricing.menu.visitFeeCents,
        extraEntreeCents: pricing.menu.extraEntreeCents,
        tiers: pricing.menu.tiers.map((t) => ({ name: t.name, perPortionCents: t.perPortionCents })),
        examples: [1, 2, 4].flatMap((people) => {
          const start = menuStartingPrice(pricing, people);
          return start ? [{ people, ...start }] : [];
        }),
      }
    : undefined;
  return <MealPrepClient packages={packages} pantryKit={pricing.pantryKitCents / 100} menuInfo={menu} />;
}
