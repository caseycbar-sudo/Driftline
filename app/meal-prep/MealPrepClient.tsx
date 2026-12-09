"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import "../home.css";
import { submitInquiry } from "../submit-inquiry";
import { smallImage } from "../site-config";
import { packageAllowance } from "../visit-plan";

type Package = { name: string; portions: number; price: number; note: string; featured?: boolean };
/** Menu pricing, when the owner has it on: a visit fee plus dishes, groceries included. */
export type MenuInfo = {
  visitFeeCents: number;
  extraEntreeCents: number;
  tiers: { name: string; perPortionCents: number }[];
  examples: { people: number; portions: number; totalCents: number }[];
};
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const peopleLabel = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

// The look of a finished week: sample photos in the style Casey packs, shown for mood.
// They are not tied to a recipe, so they don't have to match one ingredient for ingredient.
const looks: { recipe?: number; src: string; alt: string }[] = [
  { recipe: 36, src: "/cookbook/look/salmon-shrimp-spread.webp", alt: "Meal prep trays of salmon with green beans and shrimp with roasted sweet potatoes" },
  { src: "/cookbook/look/stacked-week.webp", alt: "A week of lidded meal prep containers stacked and ready for the fridge" },
  { src: "/cookbook/look/chicken-potatoes-broccoli.webp", alt: "Sliced chicken with roasted red potatoes and broccoli in a meal prep tray" },
  { recipe: 41, src: "/cookbook/look/lentil-bowls.webp", alt: "Three glass containers of lentils, black rice, chickpeas and vegetables" },
  { recipe: 37, src: "/cookbook/look/steak-bites.webp", alt: "Steak bites with roasted potatoes and green beans" },
  { recipe: 38, src: "/cookbook/look/salmon-glass.webp", alt: "Glazed salmon over quinoa and spinach in a glass container" },
  { recipe: 34, src: "/cookbook/look/wild-rice-trays.webp", alt: "Wild rice bowls with roasted sweet potato, tomato and white beans" },
  { recipe: 39, src: "/cookbook/look/turkey-rice-green-beans.webp", alt: "A meal prep tray of rice, green beans and ground turkey with sides around it" },
  { recipe: 40, src: "/cookbook/look/chicken-plate-box.webp", alt: "Grilled chicken with rice, beans and mashed potatoes in a container" },
];

const meals = [
  // Featured here only when the photo honestly matches the recipe, and shows it packed the way customers get it.
  { id: 31, title: "Herb-Roasted Chicken Thighs", detail: "Broccoli · roasted red peppers", category: "Poultry", image: "/cookbook/mp/herb-roasted-chicken-thighs-with-broccoli-and-red-peppers.webp" },
  { id: 33, title: "Paprika Chicken Thighs", detail: "Black beans · sweet potatoes", category: "Poultry", image: "/cookbook/mp/paprika-chicken-thighs-with-black-beans-and-sweet-potatoes.webp" },
  { id: 32, title: "Chicken and Potato Curry", detail: "Tomato-chili gravy · cilantro", category: "Poultry", image: "/cookbook/mp/chicken-and-potato-curry.webp" },
  { id: 34, title: "Wild Rice and White Bean Bowls", detail: "Sweet potato · kale · basil dressing", category: "Vegetarian", image: "/cookbook/mp/wild-rice-sweet-potato-and-white-bean-bowls-with-basil-dressing.webp" },
];

function CheckIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="m5 12.5 4.2 4.2L19 7" />
    </svg>
  );
}

export default function Home({ packages, pantryKit = 0, menuInfo }: { packages: Package[]; pantryKit?: number; menuInfo?: MenuInfo }) {
  const [selected, setSelected] = useState(menuInfo ? peopleLabel(2) : (packages.find((p) => p.featured) ?? packages[0]).name);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  // Signed-in customers shouldn't have to type their name and email again.
  useEffect(() => {
    fetch("/api/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { signedIn?: boolean; fullName?: string; email?: string } | null) => {
        if (!s?.signedIn) return;
        if (nameRef.current && !nameRef.current.value && s.fullName && !s.fullName.includes("@")) nameRef.current.value = s.fullName;
        if (emailRef.current && !emailRef.current.value && s.email) emailRef.current.value = s.email;
      })
      .catch(() => {});
  }, []);

  async function requestAvailability(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSending(true);
    setFormError("");
    const result = await submitInquiry({
      ...Object.fromEntries(new FormData(form)),
      inquiryType: "meal_prep",
    });
    setSending(false);
    if (result.ok) {
      form.reset();
      setSubmitted(true);
    } else {
      setFormError(result.error);
      if (result.field) (form.elements.namedItem(result.field) as HTMLElement | null)?.focus();
    }
  }
  const current = packages.find((item) => item.name === selected) ?? packages[0];

  return (
    <main>
      <SiteHeader current="/meal-prep" />
      <nav className="dp-subnav" aria-label="On this page">
        <a href="#how">How it works</a>
        <a href="#menu">The menu</a>
        <a href="#pricing">Pricing</a>
        <a href="#care">Cleanup promise</a>
        <a href="/cookbook">Cookbook</a>
        <a className="dp-subnav-cta" href="#booking">Check availability →</a>
      </nav>

      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="eyebrow">
            <span /> Welcome home to an easier week
          </p>
          <h1>
            A week of good meals,
            <br />
            <em>made in your kitchen.</em>
          </h1>
          <p className="hero-lede">
            A trusted local chef shops, cooks, portions, labels, and cleans
            up—so your refrigerator feels taken care of and your week feels
            lighter.
          </p>
          <div className="hero-actions">
            <a className="primary-btn" href="/account">
              Create your account <span>→</span>
            </a>
            <a className="text-btn" href="#how">
              <span className="play">▶</span> See how a visit works
            </a>
          </div>
        </div>
        <div
          className="hero-image"
          role="img"
          aria-label="A Driftline chef portioning freshly prepared meals in a client's home kitchen"
        >
          <div className="hero-note">
            <span className="note-check">
              <CheckIcon />
            </span>
            <span>
              <small>Today&apos;s visit</small>
              <strong>12 portions prepared</strong>
              <em>Kitchen clean · Meals labeled</em>
            </span>
          </div>
        </div>
      </section>

      <section className="promise-band" aria-label="Service highlights">
        <span>
          <CheckIcon /> {menuInfo ? "Groceries included in your price" : "Groceries at actual cost"}
        </span>
        <span>
          <CheckIcon /> Meals tailored to your household
        </span>
        <span>
          <CheckIcon /> Kitchen cleaned after every visit
        </span>
        <span>
          <CheckIcon /> Photo updates included
        </span>
      </section>

      <section className="look section" id="look" aria-labelledby="look-title">
        <div className="section-intro">
          <p className="eyebrow">
            <span /> What lands in your fridge
          </p>
          <h2 id="look-title">Open the door to a week that&apos;s already handled.</h2>
          <p>
            Every meal portioned, lidded and labeled, ready to heat and eat. Bright
            vegetables, real proteins, sauces packed on the side so nothing goes soggy.
          </p>
        </div>
        <div className="look-grid">
          {looks.map((photo, i) => (
            <figure key={photo.src} className={i === 0 ? "look-feature" : undefined}>
              {photo.recipe ? (
                <a href={`/cookbook?recipe=${photo.recipe}`} aria-label={`${photo.alt}: see the recipe`}>
                  <img src={i === 0 ? photo.src : smallImage(photo.src)} alt={photo.alt} loading={i < 3 ? "eager" : "lazy"} decoding="async" />
                  <span className="look-tag">See the recipe →</span>
                </a>
              ) : (
                <img src={i === 0 ? photo.src : smallImage(photo.src)} alt={photo.alt} loading={i < 3 ? "eager" : "lazy"} decoding="async" />
              )}
            </figure>
          ))}
        </div>
        <p className="look-credit">
          Tap a photo for its recipe · Justin Doherty, IARA MELO &amp; Ella Olsson on Pexels; Leanna Myers &amp; Ello on Unsplash
        </p>
      </section>

      <section
        className="account-invite section"
        aria-label="Customer account benefits"
      >
        <div>
          <p className="eyebrow">
            <span /> Made personal from the start
          </p>
          <h2>
            Your meals, preferences, and visits—all in one welcoming place.
          </h2>
          <p>
            Create a free Driftline account to tell us about your household,
            keep dietary needs organized, save dishes from the cookbook, and
            pick up where you left off.
          </p>
          <a className="primary-btn" href="/account">
            Set up my household <span>→</span>
          </a>
          <small>
            Already joined? <a href="/account">Sign in here</a>
          </small>
        </div>
        <div className="account-preview">
          <span className="preview-label">YOUR DRIFTLINE HOME</span>
          <h3>Good morning.</h3>
          <p>Everything we need to make this week feel lighter.</p>
          <div className="preview-item">
            <i>✓</i>
            <span>
              <strong>Household preferences</strong>
              <small>Saved and ready for your chef</small>
            </span>
          </div>
          <div className="preview-item">
            <i>12</i>
            <span>
              <strong>Weekly portions</strong>
              <small>Your preferred package</small>
            </span>
          </div>
          <div className="preview-item">
            <i>♡</i>
            <span>
              <strong>Favorite recipes</strong>
              <small>Keep meal ideas close</small>
            </span>
          </div>
        </div>
      </section>

      <section className="how section" id="how">
        <div className="section-intro">
          <p className="eyebrow">
            <span /> How it works
          </p>
          <h2>One visit. A calmer week.</h2>
          <p>
            We bring the planning and the cooking. You keep the comfort of meals
            made right at home.
          </p>
        </div>
        <div className="steps">
          <article>
            <span className="step-no">01</span>
            <div className="line" />
            <div className="step-icon">⌁</div>
            <h3>Tell us what works</h3>
            <p>
              Choose a package, share favorites, dislikes, allergies, and the
              rhythm of your household.
            </p>
          </article>
          <article>
            <span className="step-no">02</span>
            <div className="line" />
            <div className="step-icon">♨</div>
            <h3>Your chef comes to you</h3>
            <p>
              Your matched chef shops, cooks every dish in your kitchen,
              portions, labels, and tidies up.
            </p>
          </article>
          <article>
            <span className="step-no">03</span>
            <div className="step-icon">✓</div>
            <h3>Meals ready. Kitchen clean.</h3>
            <p>
              Your chef labels every dish, cleans the cooking area, and shares
              photos of the finished meals and kitchen before leaving.
            </p>
          </article>
        </div>
      </section>

      <section className="menu-section section" id="menu">
        <div className="menu-heading">
          <div>
            <p className="eyebrow light">
              <span /> 48 recipes to explore
            </p>
            <h2>
              More choice for every
              <br />
              kind of household.
            </h2>
          </div>
          <p>
            Browse poultry, beef and pork, seafood, vegetarian dishes and desserts. Save
            favorites to your account or share a family recipe of your own.
          </p>
        </div>
        <div className="meal-grid">
          {meals.map((meal) => (
            <a className="meal-card" href={`/cookbook?recipe=${meal.id}`} key={meal.title}>
              <div className="meal-photo">
                <img src={smallImage(meal.image)} alt="" loading="lazy" decoding="async" />
                <span>{meal.category}</span>
              </div>
              <div>
                <h3>{meal.title}</h3>
                <p>{meal.detail}</p>
              </div>
            </a>
          ))}
        </div>
        <div className="menu-actions">
          <a href="/cookbook">
            Browse all 48 recipes <span>→</span>
          </a>
          <p>
            Allergy-aware planning <span>·</span> Portion calculator{" "}
            <span>·</span> Add your own recipe
          </p>
        </div>
      </section>

      {menuInfo ? (
        <section className="pricing section" id="pricing">
          <div className="section-intro compact">
            <p className="eyebrow">
              <span /> Simple pricing
            </p>
            <h2>A visit fee, plus the dishes you choose.</h2>
            <p>
              The visit fee covers shopping, cooking, portioning, labeling, cleanup and travel. Each dish is priced per portion, and the groceries
              are included. Pick your dishes and you see one total before you book. No surprise grocery bill afterward.
            </p>
          </div>
          <div className="package-grid">
            <div className="package-card">
              <small>Visit fee</small>
              <strong>{usd(menuInfo.visitFeeCents)}</strong>
              <p>Per visit, with 3 entrées.{menuInfo.extraEntreeCents ? ` Add ${usd(menuInfo.extraEntreeCents)} for each extra entrée, up to 5.` : ""}</p>
            </div>
            {menuInfo.tiers.map((tier) => (
              <div className="package-card" key={tier.name}>
                <small>{tier.name} dishes</small>
                <strong>
                  {usd(tier.perPortionCents)} <em>per portion</em>
                </strong>
                <p>Each dish makes 2 portions per person.</p>
              </div>
            ))}
          </div>
          <div className="package-grid">
            {menuInfo.examples.map((example) => (
              <div className="package-card" key={example.people}>
                <small>{peopleLabel(example.people)}</small>
                <strong>
                  From {usd(example.totalCents)}
                </strong>
                <p>{example.portions} portions across 3 {menuInfo.tiers[0]?.name.toLowerCase()} entrées. Premium dishes and a dessert cost a little more.</p>
              </div>
            ))}
          </div>
          <div className="selection-bar">
            <span>
              <small>How it works</small>
              <strong>Choose dishes, see your total, then book.</strong>
              <small>Groceries and a pantry kit are included in the price.</small>
            </span>
            <a href="/start">
              See my price <span>→</span>
            </a>
          </div>
        </section>
      ) : (
      <section className="pricing section" id="pricing">
        <div className="section-intro compact">
          <p className="eyebrow">
            <span /> Simple service pricing
          </p>
          <h2>Choose the right amount for your week.</h2>
          <p>
            Service includes planning, cooking, portioning, labeling, and
            cleanup{pantryKit ? `, and a $${pantryKit} pantry kit so your chef brings the spices, oil, salt and pepper` : ""}. Groceries are charged separately at actual cost. Portions
            are split across your entrées, and each visit fits one big-project
            dish so your chef is in and out in about three hours.
          </p>
        </div>
        <div className="package-grid">
          {packages.map((item) => (
            <button
              key={item.name}
              className={`package-card ${selected === item.name ? "selected" : ""} ${item.featured ? "featured" : ""}`}
              onClick={() => setSelected(item.name)}
            >
              {item.featured ? (
                <span className="popular">Most popular</span>
              ) : null}
              <span className="radio">
                {selected === item.name ? <i /> : null}
              </span>
              <small>{item.name}</small>
              <strong>
                {item.portions} <em>portions</em>
              </strong>
              <span className="price">
                <b>${item.price}</b> / visit
              </span>
              <p className="package-dishes">{packageAllowance(item.portions)}</p>
              <p>{item.note}</p>
            </button>
          ))}
        </div>
        <div className="selection-bar">
          <span>
            <small>Your selection</small>
            <strong>
              {current.name} · {current.portions} portions
            </strong>
            <small>{packageAllowance(current.portions)}</small>
          </span>
          <span className="selection-price">
            <strong>${current.price}</strong>
            <small>+ groceries</small>
          </span>
          <a href="#booking">
            Start with {current.name} <span>→</span>
          </a>
        </div>
      </section>
      )}

      <section className="care section" id="care">
        <div className="care-card">
          <div className="care-copy">
            <p className="eyebrow light">
              <span /> Our promise after every visit
            </p>
            <h2>
              Meals ready.
              <br />
              Kitchen clean.
            </h2>
            <p>
              Your chef does more than cook. Every meal-prep visit ends with the
              food portioned and labeled, the cooking area cleaned, and photos
              added to your account so you can see exactly what was prepared.
            </p>
            <ul>
              <li>
                <CheckIcon /> Counters, sink, and cooking area cleaned
              </li>
              <li>
                <CheckIcon /> Finished-meal and clean-kitchen photos
              </li>
              <li>
                <CheckIcon /> Food labeled with storage and reheating guidance
              </li>
            </ul>
          </div>
          <div className="update-card">
            <span className="update-top">
              <i>DB</i>
              <span>
                <strong>Your Driftline visit is complete</strong>
                <small>Today at 12:42 PM</small>
              </span>
            </span>
            <div className="update-body">
              <p>
                Your meals are in the refrigerator and your kitchen has been
                cleaned.
              </p>
              <dl>
                <div>
                  <dt>3</dt>
                  <dd>dishes</dd>
                </div>
                <div>
                  <dt>12</dt>
                  <dd>portions</dd>
                </div>
                <div>
                  <dt>✓</dt>
                  <dd>cleanup done</dd>
                </div>
              </dl>
              <small>
                Open your account to view today&apos;s dishes, photos, and chef
                notes.
              </small>
            </div>
          </div>
        </div>
      </section>

      <section className="booking section" id="booking">
        <div className="booking-copy">
          <p className="eyebrow">
            <span /> Currently serving the North Coast
          </p>
          <h2>Let&apos;s make your week easier.</h2>
          <p>
            Tell us where you&apos;re located and we&apos;ll help you find the
            right package and chef.
          </p>
          <div className="service-area">
            <strong>Current service area</strong>
            <span>Astoria · Warrenton · Gearhart · Seaside · Cannon Beach</span>
          </div>
        </div>
        <form
          className="booking-form"
          onSubmit={requestAvailability}
        >
          {submitted ? (
            <div className="success">
              <span>
                <CheckIcon />
              </span>
              <h3>You&apos;re on the list.</h3>
              <p>
                Thanks! Casey will be in touch, usually within a day, to learn
                about your household and confirm availability. A confirmation
                is on its way to your inbox.
              </p>
              <button type="button" onClick={() => setSubmitted(false)}>
                Add another household
              </button>
            </div>
          ) : (
            <>
              <h3>Check availability</h3>
              <label>
                Who is the service for?
                <select name="serviceFor" defaultValue="My household">
                  <option>My household</option>
                  <option>A parent or loved one</option>
                  <option>A client I care for</option>
                </select>
              </label>
              <div className="form-row">
                <label>
                  Name
                  <input
                    required
                    ref={nameRef}
                    name="fullName"
                    autoComplete="name"
                    placeholder="First and last name"
                  />
                </label>
                <label>
                  Email
                  <input
                    required
                    ref={emailRef}
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                  />
                </label>
              </div>
              <label>
                Service ZIP code
                <input
                  required
                  name="zip"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  pattern="[0-9]{5}"
                  maxLength={5}
                  placeholder="97103"
                />
              </label>
              <label>
                Phone <small>(optional)</small>
                <input
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  placeholder="(503) 555-0123"
                />
              </label>
              <label>
                {menuInfo ? "How many people?" : "Preferred package"}
                <select
                  name="packageName"
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {menuInfo
                    ? [1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n}>{peopleLabel(n)}</option>)
                    : packages.map((item) => <option key={item.name}>{item.name}</option>)}
                </select>
              </label>
              <div
                aria-hidden="true"
                style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}
              >
                <input name="website" tabIndex={-1} autoComplete="off" />
              </div>
              <button className="primary-btn form-submit" disabled={sending}>
                {sending ? "Sending…" : "Request availability"} <span>→</span>
              </button>
              {formError ? (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              ) : null}
              <small className="privacy-note">
                No payment today. We&apos;ll contact you before anything is
                scheduled.
              </small>
            </>
          )}
        </form>
      </section>

      <SiteFooter />
    </main>
  );
}
