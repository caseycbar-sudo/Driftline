import type { Metadata } from "next";
import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";
import FoodMosaic from "./FoodMosaic";
import "./home.css";
import "./coast-edition.css";
import "./conversation.css";
import { CONTACT_EMAIL, SITE_ORIGIN, pageMetadata, smallImage } from "./site-config";
import { MarketHeroLink } from "./MarketStatus";
import ReviewsShowcase from "./ReviewsShowcase";
import { getPricing } from "../db/pricing";
import { dollars, quoteMealPrepService } from "./pricing-core";

export const metadata: Metadata = pageMetadata(
  "/",
  "Driftline Provisions · Private Chef & Private Events in Astoria, Oregon",
  "Private chef dinners, private events, and weekly in-home meal prep from Chef Casey Barella on Oregon's North Coast. Home of award-winning clam chowder at the Astoria Sunday Market.",
);

const services = [
  {
    id: "private-chef",
    kicker: "Special occasions",
    title: "Private Chef Dinners",
    body: "Multi-course dinners cooked in your home kitchen for you and your invited, non-paying guests. Menus built around what the coast is giving us that week.",
    detail: "PRIVATE_CHEF_FROM",
    image: "/cookbook/pc/hazelnut-and-herb-crusted-pork-tenderloin-with-pan-sauce-photo.webp",
    alt: "Herb-crusted pork tenderloin plated with greens and sauce",
    credit: "Sylwester Ficek / Pexels",
    href: "/private-chef",
    cta: "Plan a dinner",
  },
  {
    id: "catering",
    kicker: "Gatherings",
    title: "Private Events",
    body: "Birthdays, rehearsal dinners, and coastal get-togethers in your home. We design the menu with you and cook for you and your invited, non-paying guests. Ask us about the location before booking.",
    detail: "Menus designed together",
    image: "/cookbook/pc/meyer-lemon-panna-cotta-with-berry-compote.webp",
    alt: "Three glasses of panna cotta with berry compote",
    credit: "Mateus Campos Felipe / Unsplash",
    href: "/catering",
    cta: "Plan your event",
  },
  {
    id: "meal-prep",
    kicker: "In your kitchen",
    title: "Weekly Meal Prep",
    body: "A chef comes to your home, cooks a week of meals in your kitchen, portions and labels everything, and leaves the kitchen clean. Groceries at actual cost.",
    detail: "MEAL_PREP_FROM",
    image: "/cookbook/mp/chicken-and-potato-curry.webp",
    alt: "Chicken and potato curry packed in a meal container",
    credit: "Muhammad Khawar Nazir / Pexels",
    href: "/meal-prep",
    cta: "See how it works",
  },
];

/** Business details in the format search engines read (shown in Google's business panels). */
const businessJsonLd = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": `${SITE_ORIGIN}/#business`,
  name: "Driftline Provisions",
  description:
    "Private chef dinners, small-scale private events, and weekly in-home meal prep on Oregon's North Coast, plus award-winning clam chowder at the Astoria Sunday Market.",
  url: SITE_ORIGIN,
  email: CONTACT_EMAIL,
  image: `${SITE_ORIGIN}/gallery/scallops.webp`,
  logo: `${SITE_ORIGIN}/brand/driftline-logo-reversed.png`,
  address: { "@type": "PostalAddress", addressLocality: "Astoria", addressRegion: "OR", addressCountry: "US" },
  areaServed: ["Astoria, OR", "Warrenton, OR", "Gearhart, OR", "Seaside, OR", "Cannon Beach, OR"],
  founder: { "@type": "Person", name: "Casey Barella", jobTitle: "Chef" },
};

// Prices come from the owner dashboard, so render per request.
export const dynamic = "force-dynamic";

export default async function Home() {
  const pricing = await getPricing();
  const priceLine = (detail: string) =>
    detail === "PRIVATE_CHEF_FROM"
      ? `From ${dollars(pricing.privateChef.perGuestCents)} per guest`
      : detail === "MEAL_PREP_FROM"
        ? `From ${dollars(quoteMealPrepService(2, 2)!.totalCents)}/visit + groceries`
        : detail;
  const ordered = [services[2], services[0], services[1]];
  return (
    <main className="dp coast-edition cv-home">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(businessJsonLd).replace(/</g, "\\u003c") }}
      />
      <SiteHeader />

      {/* HERO */}
      <section className="dp-hero" id="top">
        <div className="dp-hero-copy">
          <p className="dp-eyebrow">
            <span aria-hidden="true" /> Astoria, Oregon · Chef Casey Barella
          </p>
          <h1>
            Come hungry.
            <em>I’ll cook.</em>
          </h1>
          <p className="dp-lede">
            I’m Chef Casey. My team and I come to your kitchen, cook the food you love and clean up afterward. Whether it’s a Tuesday or a big night, we’ll take care of dinner.
          </p>
          <nav className="cv-ways" aria-label="How can Casey help?">
            <span>What brings you here?</span>
            <a href="/meal-prep"><div><strong>I need help with meals throughout the week</strong><small>Meals cooked in your home, ready for the fridge.</small></div><span aria-hidden="true">↗</span></a>
            <a href="/private-chef"><div><strong>I&apos;m planning a dinner or special occasion</strong><small>A restaurant-style evening without leaving home.</small></div><span aria-hidden="true">↗</span></a>
            <a href="/contact?about=unsure#message"><div><strong>I&apos;m not sure yet</strong><small>Tell me a little. No account or plan needed.</small></div><span aria-hidden="true">↗</span></a>
          </nav>
        </div>
        <figure className="dp-hero-photo cv-food-hero">
          <img src="/cookbook/pc/lemon-herb-roast-chicken-with-pan-jus.webp" srcSet="/cookbook/pc/lemon-herb-roast-chicken-with-pan-jus-sm.webp 640w, /cookbook/pc/lemon-herb-roast-chicken-with-pan-jus.webp 1400w" sizes="(max-width:850px) 100vw, 49vw" alt="Golden roast chicken with potatoes and fresh herbs in a serving bowl" fetchPriority="high" decoding="async"/>
          <figcaption><strong>From the cookbook: roast chicken</strong><span>Menu inspiration · Cleireny / Pexels</span></figcaption>
        </figure>
      </section>

      {/* PROOF STRIP */}
      <section className="dp-strip" aria-label="About Driftline Provisions">
        <p>20+ years in professional kitchens</p>
        <p>Founder of The Chowder Stop</p>
        <p>Award-winning clam chowder</p>
        <p>Astoria to Cannon Beach</p>
      </section>

      <FoodMosaic variant="table"/>

      {/* SERVICES */}
      <section className="dp-section dp-services" id="services">
        <div className="dp-section-head">
          <p className="dp-eyebrow">
            <span aria-hidden="true" /> At your place
          </p>
          <h2>
            What can I <em>cook for you?</em>
          </h2>
        </div>
        <p className="coast-start">Not sure where to begin? <a href="/contact?about=unsure#message">Ask Casey directly →</a></p>
        <div className="dp-service-grid">
          {ordered.map((service, i) => (
            <article className="dp-service" key={service.id}>
              <a href={service.href} className="dp-service-img" tabIndex={-1} aria-hidden="true">
                <img src={smallImage(service.image)} alt="" loading="lazy" decoding="async" />
                <span>0{i + 1}</span>
              </a>
              <div className="dp-service-body">
                <small>{service.kicker}</small>
                <h3>{service.title}</h3>
                <p>{service.body}</p>
                <small className="dp-service-photo-credit">Menu inspiration · {service.credit}</small>
                <div className="dp-service-foot">
                  <span>{priceLine(service.detail)}</span>
                  <a href={service.href}>
                    {service.cta} <span aria-hidden="true">→</span>
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* SUNDAY MARKET */}
      <section className="dp-market">
        <figure>
          <img src="/gallery/chowder-stand.webp" alt="Chef Casey at the Driftline clam chowder stand" loading="lazy" />
        </figure>
        <div className="dp-market-copy">
          <p className="dp-eyebrow dp-eyebrow-light">
            <span aria-hidden="true" /> Sundays · In season
          </p>
          <h2>
            Find us at the <em>Astoria Sunday Market.</em>
          </h2>
          <p>
            Our award-winning clam chowder, made fresh and served hot every
            Sunday, Mother&apos;s Day through mid-October on 12th Street in
            downtown Astoria.
          </p>
          <div className="dp-hero-actions">
            <a className="dp-btn dp-btn-gold" href="/sunday-market">
              Market days &amp; details <span aria-hidden="true">→</span>
            </a>
          </div>
          <MarketHeroLink />
        </div>
      </section>

      {/* STORY TEASER */}
      <section className="dp-section dp-story cv-home-story">
        <figure className="dp-chef-portrait">
          <img src="/gallery/chef-casey.webp" srcSet="/gallery/chef-casey-sm.webp 640w, /gallery/chef-casey.webp 1050w" sizes="(max-width:850px) 100vw, 44vw" alt="Chef Casey Barella stirring a pot in a home kitchen" loading="lazy" decoding="async"/>
          <figcaption>Chef Casey Barella at work</figcaption>
        </figure>
        <div className="dp-story-copy">
          <p className="dp-eyebrow"><span aria-hidden="true" /> Meet the chef</p>
          <h2>Casey Barella</h2>
          <p>Casey built The Chowder Stop in Long Beach, Washington, into an award-winning favorite, then sold it to get back to cooking for the people in front of him.</p>
          <blockquote>“Great food doesn&apos;t have to be complicated. It just has to be unforgettable.”<cite>Chef Casey Barella</cite></blockquote>
          <div className="dp-hero-actions"><a className="dp-btn dp-btn-line" href="/our-story">Read Casey&apos;s story <span aria-hidden="true">→</span></a></div>
        </div>
      </section>

      <ReviewsShowcase />

      {/* PLAN YOUR TABLE */}
      <section className="dp-plan">
        <div className="dp-plan-card">
          <p className="dp-eyebrow dp-eyebrow-light">
            <span aria-hidden="true" /> Get in touch
          </p>
          <h2>
            Let&apos;s plan <em>your table.</em>
          </h2>
          <p>
            Tell us a little about what you need, even if you don’t have a date or menu yet. Casey will help you take the next step.
          </p>
          <div className="dp-plan-actions">
            <a className="dp-btn dp-btn-gold" href="/contact?about=dinner#message">
              Talk about a dinner <span aria-hidden="true">→</span>
            </a>
            <a className="dp-btn dp-btn-ghost" href="/catering#request">
              Ask about an event
            </a>
            <a className="dp-btn dp-btn-ghost" href="/contact?about=weekly#message">
              Talk about meals for the week
            </a>
            <a className="dp-btn dp-btn-ghost" href="/contact">
              Send a message
            </a>
          </div>
          <p className="dp-plan-area">
            Serving Astoria · Warrenton · Gearhart · Seaside · Cannon&nbsp;Beach
          </p>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
