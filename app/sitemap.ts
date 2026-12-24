import type { MetadataRoute } from "next";
import { PUBLIC_PATHS, SITE_ORIGIN } from "./site-config";

export default function sitemap(): MetadataRoute.Sitemap {
  // Only canonical indexed public pages, without invented last-modified dates.
  return PUBLIC_PATHS.map((path) => ({ url: `${SITE_ORIGIN}${path}` }));
}
