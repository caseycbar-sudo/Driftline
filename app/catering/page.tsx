import { serviceJsonLd, serializeJsonLd } from "../seo-schema";
import type { Metadata } from "next";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import InquiryForm from "../private-chef/InquiryForm";
import "../home.css";
import "../coast-edition.css";
import { pageMetadata, SOCIAL_IMAGES } from "../site-config";
import PhotoStrip from "../PhotoStrip";

export const metadata: Metadata = pageMetadata(
  "/catering",
  "Private In-Home Events in Astoria, OR | Driftline Provisions",
  "Plan a small private gathering in your home kitchen for you and invited non-paying guests. Ask Chef Casey about menus, dates and location eligibility.", SOCIAL_IMAGES.privateEvents,
);

const occasions = [
  {
    title: "Rehearsal dinners",
    body: "A relaxed, generous meal for your invited guests in your home, served family style or plated.",
  },
  {
    title: "Birthdays & celebrations",
    body: "Milestone dinners, graduations, and at-home celebrations with food people talk about afterward.",
  },
  {
    title: "Small gatherings at home",
    body: "Bring friends around your table for a proper sit-down meal, with a menu we plan together.",
  },
  {
    title: "Other locations",
    body: "Thinking about a vacation rental, company gathering or other venue? Talk with Casey first so we can confirm whether the location and service are eligible before accepting a booking.",
  },
];

const styles = [
  { title: "Family style", body: "Shared platters passed down the table. Warm, abundant, and easy to talk over." },
  { title: "Plated", body: "Coursed and served to each guest for a more formal evening." },
  { title: "Share the table", body: "We can discuss a menu and service style suited to your home and guests." },
];

export default function CateringPage() {
  return (
    <main className="dp coast-edition event-edition">
      <script type="application/ld+json" dangerouslySetInnerHTML={{__html:serializeJsonLd(serviceJsonLd("/catering"))}} />
      <SiteHeader current="/catering" />

      <section className="dp-hero dp-hero-short">
        <div className="dp-hero-copy">
          <p className="dp-eyebrow">
            <span aria-hidden="true" /> Private in-home events · Astoria, Oregon
          </p>
          <h1>
            Private gatherings,
            <em>handled at home.</em>
          </h1>
          <p className="dp-lede">
            Thoughtful menus built with you and cooked in your home kitchen for you
            and your invited, non-paying guests. We take care of the food so
            you can enjoy the gathering.
          </p>
          <div className="dp-hero-actions">
            <a className="dp-btn dp-btn-gold" href="/contact?about=catering#message">
              Talk to Casey <span aria-hidden="true">→</span>
            </a>
            <a className="dp-btn dp-btn-line" href="#request">
              Request a proposal
            </a>
          </div>
        </div>
        <figure className="dp-hero-photo">
          <img src="/gallery/salad-prep.webp" srcSet="/gallery/salad-prep-sm.webp 640w, /gallery/salad-prep.webp 1400w" sizes="(max-width:850px) 100vw, 50vw" width={1400} height={1050} fetchPriority="high" decoding="async" alt="Crostini, blistered cherry tomatoes and sweet corn prepped on a cutting board" />
        </figure>
      </section>

      <section className="dp-section">
        <div className="dp-section-head">
          <p className="dp-eyebrow">
            <span aria-hidden="true" /> Occasions we can help with
          </p>
          <h2>
            Small-scale events, <em>done with care.</em>
          </h2>
        </div>
        <div className="dp-tiles">
          {occasions.map((item) => (
            <article key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      <PhotoStrip
        label="Food from Driftline events"
        photos={[
          { src: "/gallery/shortrib.webp", alt: "Braised short rib over creamy polenta", caption: "Braised short rib" },
          { src: "/cookbook/pc/roasted-beet-and-citrus-salad-with-goat-cheese-and-hazelnuts-photo.webp", alt: "Beet, greens and goat cheese salad", caption: "Beet salad", credit: "Vladimír Sládek / Pexels" },
          { src: "/gallery/scallops.webp", alt: "Seared scallops with beurre blanc", caption: "Seared scallops" },
          { src: "/gallery/dessert.webp", alt: "Plated dessert with chocolate drizzle", caption: "Something sweet" },
        ]}
      />

      <section className="dp-athome" id="how">
        <div className="dp-athome-inner">
          <div>
            <p className="dp-eyebrow">
              <span aria-hidden="true" /> How it works
            </p>
            <h2>
              One conversation, <em>one clear proposal.</em>
            </h2>
            <p>
              Every event is different, so every event is quoted on its own. The
              proposal covers the menu, staffing, and anything else your event
              needs, with no surprises on the day. We confirm that the location and service are eligible before accepting any booking.
            </p>
            <div className="dp-style-list">
              {styles.map((style) => (
                <div key={style.title}>
                  <strong>{style.title}</strong>
                  <span>{style.body}</span>
                </div>
              ))}
            </div>
          </div>
          <ol className="dp-steps">
            <li>
              <strong>Tell us about the event</strong>
              <span>Date, headcount, location, and the feel you&apos;re going for.</span>
            </li>
            <li>
              <strong>We design the menu together</strong>
              <span>Casey follows up personally with ideas, then sends a proposal.</span>
            </li>
            <li>
              <strong>Event day</strong>
              <span>We cook, serve, and clean up. You enjoy your party.</span>
            </li>
          </ol>
        </div>
      </section>

      <section className="dp-request" id="request">
        <div className="dp-request-copy">
          <p className="dp-eyebrow dp-eyebrow-light">
            <span aria-hidden="true" /> Start planning
          </p>
          <h2>
            Tell us about <em>your event.</em>
          </h2>
          <p>
            Send the basics and Casey will get back to you personally with
            availability and menu ideas.
          </p>
          <p className="dp-request-area">
            Serving Astoria · Warrenton · Gearhart · Seaside · Cannon Beach, and
            nearby by request.
          </p>
        </div>
        <div className="dp-request-form">
          <InquiryForm type="catering" />
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
