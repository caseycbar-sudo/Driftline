import assert from "node:assert/strict";
import test from "node:test";
import { quoteMealPrepService, quoteBookedMealPrep, DEFAULT_PRICING } from "../app/pricing-core.ts";

test("service fee starts at $200 for two meals for two people", () => {
  assert.deepEqual(quoteMealPrepService(2, 2), {
    meals: 2,
    people: 2,
    baseCents: 20000,
    additionalMealsCents: 0,
    additionalPeopleCents: 0,
    totalCents: 20000,
  });
});

test("four meals for four people break down to $380, groceries separate", () => {
  assert.deepEqual(quoteMealPrepService(4, 4), {
    meals: 4,
    people: 4,
    baseCents: 20000,
    additionalMealsCents: 10000,
    additionalPeopleCents: 8000,
    totalCents: 38000,
  });
});

test("the service fee matches the 2–5 meal and 2–6 people chart", () => {
  const totals = [
    [20000, 22000, 24000, 26000, 28000],
    [25000, 28000, 31000, 34000, 37000],
    [30000, 34000, 38000, 42000, 46000],
    [35000, 40000, 45000, 50000, 55000],
  ];
  totals.forEach((row, mealIndex) => row.forEach((total, peopleIndex) => {
    assert.equal(quoteMealPrepService(mealIndex + 2, peopleIndex + 2).totalCents, total);
  }));
});

test("invalid or unsafe inputs do not produce a quote", () => {
  for (const [meals, people] of [[1, 2], [2, 1], [2.5, 2], [2, NaN], [Infinity, 2], [Number.MAX_SAFE_INTEGER, 2]]) {
    assert.equal(quoteMealPrepService(meals, people), null);
  }
});


import { parseRequestInput } from "../app/request-core.ts";
import { bookedMealPrepCharge } from "../app/billing-core.ts";

test("booking validation, server quote and payment agree regardless of client price or legacy settings", () => {
  const now = Date.UTC(2026, 8, 30, 18);
  for (const [meals, people, total] of [[2, 2, 20000], [5, 6, 55000]]) {
    const body = {
      recipeIds: Array.from({ length: meals }, (_, i) => i + 1).concat(99),
      people, priceCents: 1, packageName: "Weekly", entrees: 1,
      windows: [{ date: "2026-10-03", from: "09:00", to: "13:00" }],
      city: "Astoria", acceptedPolicy: true,
    };
    for (const enabled of [false, true]) {
      const pricing = { ...DEFAULT_PRICING, menu: { ...DEFAULT_PRICING.menu, enabled } };
      const parsed = parseRequestInput(body, pricing, now, [], new Set([99]));
      assert.equal(parsed.ok, true);
      const quote = parsed.quote;
      assert.deepEqual(quote, quoteBookedMealPrep(meals, people));
      assert.equal(quote.totalCents, total);
      assert.equal(quote.portions, meals * people);
      assert.deepEqual(bookedMealPrepCharge(quote.packageName, total, 0), { serviceCents: total, groceryCents: 0, amountCents: total });
      assert.deepEqual(bookedMealPrepCharge(quote.packageName, total, 1234), { serviceCents: total, groceryCents: 1234, amountCents: total + 1234 });
      assert.equal(bookedMealPrepCharge(quote.packageName, 1, 0), null);
      for (const invalid of [{ people: 1 }, { people: 2.5 }, { people: "2" }, { people: null }, { people: 9 }, { recipeIds: [1, 1] }, { recipeIds: [1, 2.5] }, { recipeIds: [1] }, { recipeIds: [1, 2, 3, 4, 5, 6] }]) {
        assert.equal(parseRequestInput({ ...body, ...invalid }, pricing, now).ok, false);
      }
    }
  }
});
