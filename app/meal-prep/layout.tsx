import type { Metadata } from "next";
import { pageMetadata, SOCIAL_IMAGES } from "../site-config";

export const metadata: Metadata = pageMetadata(
  "/meal-prep",
  "In-Home Meal Prep in Astoria & Warrenton, OR | Driftline",
  "Weekly meal prep in your home kitchen: planning, shopping, cooking, portioning and cleanup. From $200 a visit, plus groceries. Serving Astoria and Warrenton, OR.", SOCIAL_IMAGES.mealPrep,
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
