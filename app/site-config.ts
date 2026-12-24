import type { Metadata } from "next";

/** Public contact details shown on the site. */
export const CONTACT_EMAIL = "driftlineprovisions@gmail.com";
export const SOCIAL_IMAGE = {url:"/gallery/scallops.webp",width:1400,height:1050,alt:"Seared sea scallops with beurre blanc, plated by Chef Casey Barella"};
export const SOCIAL_IMAGES = {
  mealPrep: {url:"/cookbook/mp/herb-roasted-chicken-thighs-with-broccoli-and-red-peppers.webp",width:1400,height:1120,alt:"Herb-roasted chicken, broccoli and red peppers in a prepared meal container"},
  privateChef: SOCIAL_IMAGE,
  privateEvents: {url:"/gallery/salad-prep.webp",width:1400,height:1050,alt:"Crostini, cherry tomatoes and sweet corn prepared on a cutting board"},
  cookbook: {url:"/cookbook/mp/baked-falafel-bowls-with-herbed-rice-and-roasted-vegetables.webp",width:1400,height:1050,alt:"Meal prep inspiration: falafel with herbed rice and vegetables"},
  dinnerCookbook: {url:"/cookbook/pc/steamed-clams-in-garlic-white-wine-butter-with-grilled-bread.webp",width:1400,height:1050,alt:"Dinner menu inspiration: steamed clams with grilled bread"},
  chef: {url:"/gallery/chef-casey.webp",width:1050,height:1400,alt:"Chef Casey Barella cooking in a home kitchen"},
  market: {url:"/gallery/chowder-stand.webp",width:1400,height:1050,alt:"Chef Casey at the Driftline clam chowder stand"},
} as const;

/** The one public address Google should treat as the site (driftlineprovisions.com forwards here). */
export const SITE_ORIGIN = "https://www.driftlineprovisions.com";

/** Public pages, in the order they appear in the sitemap. */
export const PUBLIC_PATHS = [
  "/",
  "/private-chef",
  "/catering",
  "/meal-prep",
  "/sunday-market",
  "/our-story",
  "/contact",
  "/faq",
  "/cookbook",
  "/cookbook?side=private-chef",
  "/disclosures",
] as const;

/** Title, description, canonical address and share preview for a public page. */
export function pageMetadata(path: string, title: string, description: string, image = SOCIAL_IMAGE): Metadata {
  return {
    title,
    description,
    alternates: { canonical: SITE_ORIGIN + path },
    openGraph: { title, description, url: SITE_ORIGIN + path, siteName: "Driftline Provisions", type: "website", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/** For accounts, staff screens and sign-in: keep them out of search results. */
export const PRIVATE_PAGE: Metadata = { robots: { index: false, follow: false } };

/** The 640px-wide version of a photo, for cards and thumbnails. */
export function smallImage(src: string): string {
  return /\.webp$/.test(src) && (src.startsWith("/gallery/") || src.startsWith("/cookbook/")) ? src.replace(/\.webp$/, "-sm.webp") : src;
}
