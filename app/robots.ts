import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "./site-config";

// These are crawler directives, never authentication. The dish photo route
// serves publicly published recipe images only, not household visit photos.
const restricted = ["/account", "/chef", "/staff", "/portal", "/signout", "/auth/", "/api/"];
const original = [...restricted, "/signin"];
const searchAllows = ["/", "/api/dish-photo/"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Allow public sign-in HTML to be crawled so its noindex can be read.
      { userAgent: "*", allow: searchAllows, disallow: restricted },
      // Explicit ChatGPT Search permission for the public website, not staff/auth/API data.
      { userAgent: "OAI-SearchBot", allow: searchAllows, disallow: original },
      // Leave training bot policy exactly as before; no broader API or sign-in access.
      { userAgent: "GPTBot", allow: "/", disallow: original },
    ],
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
  };
}
