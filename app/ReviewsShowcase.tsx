"use client";

import { useEffect, useState } from "react";

type PublicReview = { id: number; displayName: string; town: string; service: string; rating: number; body: string; verified: boolean };

/**
 * "Kind words" section. Shows only approved reviews from verified clients. Until one is available,
 * shows existing chef credentials and experience (not a testimonial).
 */
export default function ReviewsShowcase({ service }: { service?: string }) {
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  useEffect(() => {
    fetch("/api/reviews")
      .then((r) => (r.ok ? r.json() : { reviews: [] }))
      .then((b: { reviews: PublicReview[] }) => setReviews(b.reviews))
      .catch(() => {});
  }, []);
  const verified = reviews.filter(r=>Boolean(r.verified)&&!/\bcater(?:ing|ed)?\b/i.test(r.body));
  const list = (service ? verified.filter((r) => r.service === service) : verified).slice(0, 3);
  if (!list.length) return (
    <section className={service?"dp-section dp-trust":"dp-section dp-trust dp-trust-compact"} aria-label="Casey's cooking experience and service">
      {service&&<figure><img src="/gallery/chowder-stand.webp" alt="Casey at the Driftline chowder stand" loading="lazy" decoding="async"/></figure>}
      <div><p className="dp-eyebrow"><span aria-hidden="true"/> Experience you can trust</p>
      <h2>Good food, <em>years in the making.</em></h2>
      <p>Casey has spent more than 20 years in professional kitchens. He founded The Chowder Stop in Long Beach, Washington, and now cooks on Oregon&apos;s North Coast.</p>
      <dl><div><dt>20+ years</dt><dd>Professional kitchen experience</dd></div><div><dt>Award-winning chowder</dt><dd>Find Casey at the Astoria Sunday Market in season</dd></div></dl>
      <a href="/our-story">Get to know Casey ↗</a></div>
    </section>
  );
  return (
    <section className="dp-section dp-reviews" aria-labelledby="reviews-heading">
      <div className="dp-section-head">
        <p className="dp-eyebrow">
          <span aria-hidden="true" /> Kind words
        </p>
        <h2 id="reviews-heading">
          From the people <em>we&apos;ve cooked for.</em>
        </h2>
      </div>
      <div className="dp-review-grid">
        {list.map((r) => (
          <figure key={r.id} className="dp-review">
            <div className="dp-review-stars" aria-label={`${r.rating} out of 5 stars`}>
              {"★".repeat(r.rating)}
            </div>
            <blockquote>{r.body}</blockquote>
            <figcaption>
              <strong>{r.displayName}</strong>
              {r.town ? `, ${r.town}` : ""}
              <span>
                {r.service === "Catering" ? "Private event" : r.service}
                {" · Verified client"}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
