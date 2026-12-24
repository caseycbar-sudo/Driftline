import { CONTACT_EMAIL, SITE_ORIGIN, SOCIAL_IMAGE } from "./site-config.ts";

const context = "https://schema.org";
const organizationId = `${SITE_ORIGIN}/#business`;

/** These are the towns stated on the public site, not storefront locations. */
const areaServed = ["Astoria", "Warrenton", "Gearhart", "Seaside", "Cannon Beach"].map(name => ({
  "@type": "City",
  name,
  containedInPlace: { "@type": "State", name: "Oregon" },
}));

/** A service-area business, without implying a physical location open to customers. */
export const organizationJsonLd = {
  "@context": context,
  "@type": "Organization",
  "@id": organizationId,
  name: "Driftline Provisions",
  url: `${SITE_ORIGIN}/`,
  description: "Private chef dinners, small-scale private in-home events and weekly in-home meal prep on Oregon's North Coast.",
  email: CONTACT_EMAIL,
  logo: `${SITE_ORIGIN}/brand/driftline-logo-dark.png`,
  image: `${SITE_ORIGIN}${SOCIAL_IMAGE.url}`,
  areaServed,
  founder: { "@type": "Person", name: "Casey Barella", jobTitle: "Chef" },
};

const services = {
  "/meal-prep": {
    name: "Weekly in-home meal prep",
    serviceType: "In-home meal prep",
    description: "Plan the meals with Driftline. Your chef shops, cooks in your home kitchen, portions and labels meals, stocks the fridge and cleans up. Groceries are at actual cost.",
  },
  "/private-chef": {
    name: "Private chef dinners",
    serviceType: "In-home private chef dining",
    description: "Custom menu planning, grocery sourcing, cooking and plated service in your home kitchen for you and your invited, non-paying guests, followed by kitchen cleanup.",
  },
  "/catering": {
    name: "Private events",
    serviceType: "Small-scale private in-home dining",
    description: "Menus planned together and cooked in your home kitchen for you and your invited, non-paying guests. Ask Driftline to confirm whether any other venue and service are eligible before booking.",
  },
} as const;

type ServicePath = keyof typeof services;

/** Mark up only a real service on its matching public page. No static price promises. */
export function serviceJsonLd(path: ServicePath) {
  const url = `${SITE_ORIGIN}${path}`;
  return {
    "@context": context,
    "@type": "Service",
    "@id": `${url}#service`,
    ...services[path],
    url,
    provider: { "@type": "Organization", "@id": organizationId, name: "Driftline Provisions", url: `${SITE_ORIGIN}/` },
    areaServed,
  };
}

/** Safe inside an application/ld+json script. Escaping markup does not alter its parsed value. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
