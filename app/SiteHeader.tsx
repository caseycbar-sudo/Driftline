"use client";

import { useEffect, useState } from "react";
import BrandLogo from "./BrandLogo";
import Link from "next/link";

const links = [
  { href: "/private-chef", label: "Private Chef" },
  { href: "/catering", label: "Private Events" },
  { href: "/meal-prep", label: "Meal Prep" },
  { href: "/cookbook", label: "Cookbook" },
  { href: "/sunday-market", label: "Sunday Market" },
  { href: "/our-story", label: "Our Story" },
  { href: "/faq", label: "Questions" },
  { href: "/contact", label: "Contact" },
];

type Session = { signedIn: boolean; role: "admin" | "chef" | null; firstName: string };

/** Where the signed-in person's own area lives, and what to call it. */
function homeFor(session: Session | null) {
  if (!session?.signedIn) return { href: "/account", label: "Sign in" };
  // Staff links are deliberately not shown on the public site. The team uses /staff.
  return { href: "/account", label: "My account" };
}

export default function SiteHeader({ current }: { current?: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const home = homeFor(session);
  const contactHref = current === "/meal-prep" ? "/contact?about=weekly#message" : current === "/private-chef" ? "/contact?about=dinner#message" : current === "/catering" ? "/contact?about=catering#message" : "/contact?about=unsure#message";

  useEffect(() => {
    fetch("/api/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: Session | null) => s && setSession(s))
      .catch(() => {});
  }, []);

  const navigationLinks = links.map((link) => (
    <a key={link.href} href={link.href} aria-current={current === link.href ? "page" : undefined}>
      {link.label}
    </a>
  ));

  return (
    <header className="dp-header dp-shell">
      <Link className="dp-header-logo" href="/" aria-label="Driftline Provisions home">
        <BrandLogo />
      </Link>
      <nav className="dp-nav dp-nav-desktop" aria-label="Main navigation">
        {navigationLinks}
      </nav>
      <div className="dp-header-actions">
        <a className="dp-signin" href={home.href}>{home.label}</a>
        <a className="dp-btn dp-btn-gold" href={contactHref}>Talk to Casey <span aria-hidden="true">→</span></a>
      </div>

      {/* Native disclosure, not a React-controlled toggle. It opens even before
          hydration and its links follow the summary in keyboard order. */}
      <details className="dp-mobile-menu" suppressHydrationWarning>
        <summary className="dp-menu-toggle" aria-controls="dp-mobile-navigation">
          <span className="dp-menu-icon" aria-hidden="true"><span /><span /><span /></span>
          <span className="dp-menu-label">Menu</span>
        </summary>
        <nav id="dp-mobile-navigation" className="dp-nav dp-nav-mobile" aria-label="Main navigation">
          {session?.signedIn ? (
            <div className="dp-nav-account">
              <small>{session.firstName ? `Signed in · ${session.firstName}` : "Signed in"}</small>
              <a href={home.href}>{home.label} →</a>
              <a href="/signout?return_to=%2F">Sign out</a>
            </div>
          ) : null}
          {navigationLinks}
          {session?.signedIn ? null : <a className="dp-nav-signin" href="/account">Sign in</a>}
          <a className="dp-nav-cta-mobile" href={contactHref}>Talk to Casey →</a>
        </nav>
      </details>
    </header>
  );
}
