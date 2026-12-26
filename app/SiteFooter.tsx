import BrandLogo from "./BrandLogo";
import Link from "next/link";
import {PUBLIC_CHEF_APPLICATIONS_OPEN} from "./release-gates";

export default function SiteFooter() {
  return (
    <div className="dp-footer dp-shell" role="contentinfo">
      <div className="dp-footer-brand">
        <Link href="/" aria-label="Driftline Provisions home">
          <BrandLogo />
        </Link>
        <p>Coastal cooking for your table. Private chef, private events, and in-home meal prep on Oregon&apos;s North Coast.</p>
      </div>
      <div className="dp-footer-col">
        <p className="dp-footer-heading">Services</p>
        <a href="/private-chef">Private Chef</a>
        <a href="/catering">Private Events</a>
        <a href="/meal-prep">Weekly Meal Prep</a>
        <a href="/cookbook">Cookbook</a>
      </div>
      <div className="dp-footer-col">
        <p className="dp-footer-heading">Sunday Market</p>
        <span>12th Street, downtown Astoria</span>
        <span>Sundays 10am to 3pm</span>
        <span>Mother&apos;s Day to mid-October</span>
        <a href="/sunday-market">Market details →</a>
      </div>
      <div className="dp-footer-col">
        <p className="dp-footer-heading">Driftline</p>
        <a href="/our-story">Our Story</a>
        <a href="/contact">Contact</a>
        <a href="/faq">Questions</a>
        <a href="/account">Customer sign in</a>
        {PUBLIC_CHEF_APPLICATIONS_OPEN?<a href="/join-the-team">Join the team</a>:null}
        <a href="/disclosures">Disclosures</a>
      </div>
      <small>© 2026 Driftline Provisions · Astoria, Oregon</small>
    </div>
  );
}
