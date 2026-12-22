import assert from "node:assert/strict";
import test from "node:test";
import { quoteMealPrepService } from "../app/pricing-core.ts";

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
