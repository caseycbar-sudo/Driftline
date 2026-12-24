import type { Metadata } from "next";
import { pageMetadata, SOCIAL_IMAGES } from "../site-config";
import CookbookClient from "./CookbookClient";
import { getCookbook } from "../../db/cookbook";

// Casey can edit dishes from the dashboard, so the cookbook is built per request.
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// The two menu collections are distinct, server-rendered public content.
// Recipe selections are not separate rich-result or indexed recipe pages.
export async function generateMetadata({searchParams}:{searchParams:SearchParams}): Promise<Metadata> {
  const p=await searchParams;
  const one=(key:string)=>(Array.isArray(p[key])?p[key]?.[0]:p[key])??"";
  let dinner=one("side")==="private-chef";
  const recipeId=Number(one("recipe"));
  if (Number.isSafeInteger(recipeId)&&recipeId>0) {
    const selected=(await getCookbook()).find(r=>r.id===recipeId);
    if (selected) dinner=selected.side==="private-chef";
  }
  return dinner
    ? pageMetadata("/cookbook?side=private-chef","Private Chef Dinner Menu Ideas | Driftline Cookbook","Browse private dinner menu ideas with ingredients and allergens from Chef Casey Barella’s Oregon Coast cookbook. Save dishes to discuss your in-home dinner.",SOCIAL_IMAGES.dinnerCookbook)
    : pageMetadata("/cookbook","Weekly Meal Prep Menu Ideas | Driftline Cookbook","Browse weekly meal prep recipes and menu ideas for your in-home personal chef visit in Astoria or Warrenton, Oregon. Explore ingredients and save dishes.",SOCIAL_IMAGES.cookbook);
}

export default async function CookbookPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (key: string) => (Array.isArray(params[key]) ? params[key]?.[0] : params[key]) ?? "";
  return (
    <CookbookClient
      recipes={await getCookbook()}
      initialRecipeId={Number(one("recipe")) || 0}
      initialSide={one("side") === "private-chef" ? "private-chef" : "meal-prep"}
      startAddingRecipe={one("add") === "recipe"}
    />
  );
}
