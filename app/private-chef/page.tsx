import { serviceJsonLd, serializeJsonLd } from "../seo-schema";
import "./private-chef.css";
import InquiryForm from "./InquiryForm";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import "../home.css";
import "../coast-edition.css";
import "../conversation.css";
import FoodIdeas from "../FoodIdeas";
import {getCookbook} from "../../db/cookbook";
import type { Metadata } from "next";
import { pageMetadata, smallImage, SOCIAL_IMAGES } from "../site-config";
import ReviewsShowcase from "../ReviewsShowcase";
import { getPricing } from "../../db/pricing";
import { dollars } from "../pricing-core";

export const metadata: Metadata = pageMetadata(
  "/private-chef",
  "Private Chef Dinners in Astoria, OR | Driftline Provisions",
  "Chef Casey Barella plans, cooks and serves private dinners in your home kitchen in Astoria, Warrenton and Oregon’s North Coast. Ask about your date.", SOCIAL_IMAGES.privateChef,
);

const occasions = ["Anniversaries", "Birthday dinners", "Dinner with friends", "Celebrations", "Family gatherings", "Just because"];

const sampleMenus = [
  { name: "The North Coast", detail: "Oysters on the half shell · pan-roasted halibut with chanterelles · marionberry cobbler", image: "/cookbook/pc/oysters-on-the-half-shell-with-champagne-mignonette.webp", alt: "Oysters on the half shell", imageHeight: 960, credit: "Photo: Mitili Mitili / Unsplash" },
  { name: "The Hearth Table", detail: "Butternut squash soup with brown butter · braised short ribs with polenta · chocolate hazelnut torte", image: "/gallery/shortrib.webp", alt: "Braised short ribs over creamy polenta", imageHeight: 853 },
  { name: "Garden & Tide", detail: "Summer corn and tomato bruschetta · seared scallops with beurre blanc · Meyer lemon panna cotta", image: "/gallery/salad-prep.webp", alt: "Crostini, cherry tomatoes and sweet corn on a cutting board", imageHeight: 480 },
];

// Prices come from the owner dashboard, so render per request.
export const dynamic = "force-dynamic";

const NUMBER_WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

export default async function PrivateChefPage() {
  const [{privateChef},cookbook] = await Promise.all([getPricing(),getCookbook()]);
  const dishCount=cookbook.filter(d=>d.side==="private-chef").length;
  const minWord = NUMBER_WORDS[privateChef.minGuests] ?? String(privateChef.minGuests);
  return <main className="pc-page coast-dinner">
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:serializeJsonLd(serviceJsonLd("/private-chef"))}} />
    <SiteHeader current="/private-chef" />

    <section className="pc-hero">
      <div className="pc-hero-photo"><img src="/gallery/scallops.webp" srcSet="/gallery/scallops-sm.webp 640w, /gallery/scallops.webp 1400w" sizes="(max-width:900px) 100vw, max(65vw,800px)" width={1400} height={1050} alt="Chef Casey Barella’s seared sea scallops with beurre blanc, plated for a private dinner" fetchPriority="high" decoding="async" /></div>
      <div className="pc-hero-copy">
        <p className="pc-kicker">PRIVATE CHEF · ASTORIA, OREGON</p>
        <h1>Private dinners.<br/><em>I’ll handle the rest.</em></h1>
        <p>Whether it’s a birthday or dinner with friends, we&apos;ll cook in your home kitchen for you and your invited, non-paying guests, then wash up. You get to sit at the table.</p>
        <div><a className="pc-primary" href="/contact?about=dinner#message">Talk to Casey <span>↗</span></a><a href="#menus">See menu ideas ↓</a><a href="#pricing">See starting prices ↓</a></div>
        <p className="pc-start-price">Three-course dinners from {dollars(privateChef.perGuestCents)} per guest for {privateChef.minGuests} or more. {privateChef.minGuests>2&&privateChef.smallTableMinCents>0?`Smaller tables from ${dollars(privateChef.smallTableMinCents)}.`:""}</p>
        <small>Astoria · Warrenton · Gearhart · Seaside · Cannon Beach</small>
      </div>
    </section>

    <section className="pc-included">
      <span>Custom menu planning</span><span>Grocery sourcing</span><span>Cooking in your kitchen</span><span>Plated service</span><span>Complete cleanup</span>
    </section>

    <section className="pc-intro" id="experience">
      <div><p className="pc-kicker">A DINNER THAT FEELS LIKE YOURS</p><h2>Be a guest<br/>in your own home.</h2></div>
      <div><p>No reservations, no driving, no hosting from the stove. We design the menu around your occasion, shop for every ingredient, cook in your kitchen, serve each course, and leave the cooking area clean.</p><p>You choose the people and the feeling. We take care of the dinner.</p></div>
    </section>

    <section className="pc-process">
      <article><b>01</b><h3>Tell us about the table</h3><p>Share your date, guest count, occasion, favorite flavors, dietary needs, and the mood you want.</p></article>
      <article><b>02</b><h3>Approve your custom menu</h3><p>We create a seasonal proposal and make thoughtful adjustments before anything is purchased.</p></article>
      <article><b>03</b><h3>Enjoy the evening</h3><p>Your chef shops, arrives prepared, cooks, plates, serves, and leaves the kitchen clean.</p></article>
    </section>

    <section className="pc-menus" id="menus">
      <div className="pc-section-head"><p className="pc-kicker">MENU INSPIRATION</p><h2>What are you<br/>in the mood for?</h2><p>Every menu is customized. These are ideas, not fixed packages.</p></div>
      <div className="pc-menu-grid">{sampleMenus.map(menu => <article key={menu.name}><div><img src={smallImage(menu.image)} width={640} height={menu.imageHeight} alt={menu.alt} loading="lazy" decoding="async" /></div><span>SAMPLE EXPERIENCE</span><h3>{menu.name}</h3><p>{menu.detail}</p>{menu.credit?<small className="pc-menu-credit">{menu.credit}</small>:null}<a href="/contact?about=dinner#message">Talk about your dinner →</a></article>)}</div>
      <p className="pc-menu-more"><a href="/cookbook?side=private-chef">Browse all {dishCount} dinner dishes and save ideas →</a></p><div className="pc-food-ideas"><FoodIdeas topic="dinner"/></div>
    </section>

    <section className="pc-occasions"><div><p className="pc-kicker">WORTH GATHERING FOR</p><h2>Big occasion or quiet celebration.</h2><p>Private dining works beautifully for an intimate table of two, a coastal getaway, or a gathering with the people you most want time with.</p></div><ul>{occasions.map(item => <li key={item}>{item}<span>↗</span></li>)}</ul></section>

    <section className="pc-price" id="pricing">
      <div><p className="pc-kicker">CLEAR STARTING PRICES</p><h2>A complete private-dining experience.</h2><p>Menu planning, shopping coordination, in-home cooking, plated service, and kitchen cleanup are included. Final proposals reflect menu ingredients, staffing, travel, rentals, and the needs of your home.</p></div>
      <div className="pc-price-card"><small>THREE-COURSE DINNER</small><strong>From <em>{dollars(privateChef.perGuestCents)}</em> per guest</strong><p>{minWord}-guest minimum · groceries included in the proposal</p>{privateChef.minGuests > 2 && privateChef.smallTableMinCents > 0 ? <><hr/><small>INTIMATE TABLES OF 2–{privateChef.minGuests - 1}</small><strong>From <em>{dollars(privateChef.smallTableMinCents)}</em></strong></> : null}<p>A minimum keeps a small-table experience fully staffed and beautifully executed.</p><a href="/contact?about=dinner#message">Talk through your dinner →</a></div>
    </section>

    <div className="dp"><ReviewsShowcase service="Private chef dinner" /></div>
    <section className="pc-details"><h2>What your evening includes</h2><div><article><h3>Before</h3><p>Personal consultation, custom menu, dietary review, ingredient sourcing, and a clear proposal.</p></article><article><h3>During</h3><p>On-site preparation, restaurant-quality cooking, thoughtful pacing, plating, and table service.</p></article><article><h3>After</h3><p>Leftovers packed when appropriate, dishes handled, cooking surfaces cleaned, and kitchen left ready for you.</p></article></div><small>Specialty rentals, additional servers, extensive travel, alcohol, and extraordinary ingredients may be quoted separately.</small></section>

    <section className="pc-inquiry" id="inquire">
      <div><p className="pc-kicker">READY TO DISCUSS A DATE?</p><h2>Ask about a specific date.</h2><p>Send the basics and we’ll follow up with availability and a menu conversation. For a vacation rental or another venue, ask us to confirm that the location and service are eligible before booking. No payment is taken with this request. <a href="/contact?about=dinner#message">No date yet? Just send Casey a note.</a></p></div>
      <InquiryForm/>
    </section>

    <SiteFooter />
  </main>;
}
