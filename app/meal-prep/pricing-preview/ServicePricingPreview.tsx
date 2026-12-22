"use client";

import { useState } from "react";
import { dollars, quoteMealPrepService } from "../../pricing-core";
import "./preview.css";

export default function ServicePricingPreview() {
  const [meals, setMeals] = useState(2);
  const [people, setPeople] = useState(2);
  const quote = quoteMealPrepService(meals, people);
  if (!quote) return null;

  return (
    <main className="service-preview">
      <div className="service-preview__shell">
        <p className="service-preview__brand">DRIFTLINE <span> / MEAL PREP</span></p>
        <p className="service-preview__badge">LOCAL PREVIEW · NOT CONNECTED TO BOOKING</p>
        <h1>Make room for a good week.</h1>
        <p className="service-preview__intro">Explore the service fee for meals prepared for your household. Groceries are separate.</p>
        <div className="service-preview__grid">
          <section className="service-preview__choices" aria-labelledby="plan-title">
            <h2 id="plan-title">Your meal plan</h2>
            <p>Each meal serves the same number of people.</p>
            <label htmlFor="preview-meals">Meals</label>
            <select id="preview-meals" value={meals} onChange={(event) => setMeals(Number(event.target.value))}>
              {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} meals</option>)}
            </select>
            <label htmlFor="preview-people">People per meal</label>
            <select id="preview-people" value={people} onChange={(event) => setPeople(Number(event.target.value))}>
              {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} people</option>)}
            </select>
            <p className="service-preview__hint">Starts at $200 for 2 meals serving 2. Add $50 per additional meal and $10 per extra person per meal.</p>
          </section>
          <section className="service-preview__quote" aria-labelledby="quote-title" aria-live="polite">
            <p className="service-preview__eyebrow">SERVICE FEE</p>
            <h2 id="quote-title">{dollars(quote.totalCents)}</h2>
            <p>For {meals} meals serving {people} people</p>
            <dl>
              <div><dt>Base · 2 meals for 2</dt><dd>{dollars(quote.baseCents)}</dd></div>
              <div><dt>Additional meals</dt><dd>{dollars(quote.additionalMealsCents)}</dd></div>
              <div><dt>Additional people</dt><dd>{dollars(quote.additionalPeopleCents)}</dd></div>
            </dl>
            <p className="service-preview__grocery">Groceries are charged separately and are not included in this amount.</p>
          </section>
        </div>
        <p className="service-preview__footnote">Preview only. Existing booking and order pricing have not been changed.</p>
      </div>
    </main>
  );
}
