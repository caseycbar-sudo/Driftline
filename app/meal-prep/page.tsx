import MealPrepClient from "./MealPrepClient";
import { getCookbook } from "../../db/cookbook";

export const dynamic = "force-dynamic";
export default async function MealPrepPage() {
  const recipes = (await getCookbook()).filter(r => r.side === "meal-prep").map(({id,title,category,description,dietary,allergens,ingredients}) => ({id,title,category,description,dietary,allergens,searchTerms:ingredients.join(" ")}));
  return <MealPrepClient dishes={recipes} />;
}
