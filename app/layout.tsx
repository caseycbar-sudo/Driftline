import type { Metadata } from "next";
import { SITE_ORIGIN, SOCIAL_IMAGE } from "./site-config";
import AccountBadge from "./AccountBadge";
import { EARLY_MENU_SCRIPT } from "./early-menu";
import "./globals.css";
import "./brand-refresh.css";
import "./public-formatting.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "Driftline Provisions",
  description: "Private chef dinners, private events, and weekly in-home meal prep on Oregon's North Coast.",
  openGraph: { title: "Driftline Provisions", description: "Private chef dinners, private events, and weekly in-home meal prep on Oregon's North Coast.", siteName: "Driftline Provisions", type: "website", images: [SOCIAL_IMAGE] },
  twitter: { card: "summary_large_image", title: "Driftline Provisions", description: "Private chef dinners, private events, and weekly in-home meal prep on Oregon's North Coast.", images: [SOCIAL_IMAGE] },
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><script dangerouslySetInnerHTML={{ __html: EARLY_MENU_SCRIPT }} />{children}<AccountBadge /></body></html>;
}
