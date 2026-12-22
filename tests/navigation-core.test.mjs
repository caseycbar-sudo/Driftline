import assert from "node:assert/strict";
import test from "node:test";
import { sessionDisplayStatus, hasWaitedDay, isOverviewRequestWaiting, isOldUnresolved, needsChefCoverage } from "../app/navigation-core.ts";
import { quoteBookedMealPrep, bookedMealPrepFromName, mealPrepPlanPath, MIN_MEALS, MAX_MEALS, MIN_MEAL_PEOPLE, MAX_MEAL_PEOPLE } from "../app/pricing-core.ts";
import { readFileSync } from "node:fs";

test("all independent meal and people selections preserve the package and plan path", () => {
  for (let meals = MIN_MEALS; meals <= MAX_MEALS; meals++) {
    for (let people = MIN_MEAL_PEOPLE; people <= MAX_MEAL_PEOPLE; people++) {
      const quote = quoteBookedMealPrep(meals, people);
      assert.deepEqual(bookedMealPrepFromName(quote.packageName), quote);
      assert.equal(mealPrepPlanPath(meals, people), `/account/plan?meals=${meals}&people=${people}`);
    }
  }
});

test("completed linked visit overrides stale request copy and needs no staffing", () => {
  assert.equal(sessionDisplayStatus("scheduled", "completed"), "Completed");
  assert.equal(sessionDisplayStatus("change_requested", "completed"), "Completed");
  assert.equal(sessionDisplayStatus("needs_new_time"), "Needs a new time");
  assert.equal(needsChefCoverage({ chefEmail: "", status: "completed" }), false);
  assert.equal(needsChefCoverage({ chefEmail: "", status: "cancelled" }), false);
  assert.equal(needsChefCoverage({ chefEmail: "", status: "scheduled" }), true);
});

test("age flag distinguishes unresolved requests without changing status", () => {
  const now = Date.parse("2026-12-21T00:00:00Z");
  for (const status of ["new", "contacted", "consultation", "proposal sent", "booked", "declined"]) {
    const lead = { createdAt: "2026-11-21T00:00:00Z", status };
    assert.equal(isOldUnresolved(lead, now), !["booked", "declined"].includes(status));
    assert.equal(lead.status, status);
    assert.equal(isOldUnresolved({ ...lead, createdAt: "2026-12-01T00:00:00Z" }, now), false);
  }
});

test("persistent navigation retains mobile overflow and focus affordances", () => {
  const css = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(css("../app/account/Overview.css"), /position: sticky;[^}]*overflow-x: auto/);
  assert.match(css("../app/portal/ChefFieldApp.css"), /@media \(max-width:700px\).*top: 64px/);
  assert.match(css("../app/globals.css"), /meal-choice-controls select:focus-visible/);
});

test("overview keeps a scheduled request while the chef has not confirmed", () => {
  assert.equal(isOverviewRequestWaiting("scheduled", false), true);
  assert.equal(isOverviewRequestWaiting("scheduled", true), false);
  assert.equal(isOverviewRequestWaiting("requested", false), true);
  for (const status of ["completed", "declined", "cancelled", "closed"]) assert.equal(isOverviewRequestWaiting(status, false), false);
  const page = readFileSync(new URL("../app/account/page.tsx", import.meta.url), "utf8");
  const overview = readFileSync(new URL("../app/account/Overview.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("event?.status === \"completed\" ? null : request"));
  assert.ok(overview.includes("isOverviewRequestWaiting(r.status"));
});

test("request pane header wins over shared card header styles", () => {
  const css = readFileSync(new URL("../app/portal/PrivateChefLeads.css", import.meta.url), "utf8");
  assert.match(css, /\.p-card\.pc-lead-list\s*>\s*header\s*\{[^}]*display:\s*grid/);
  assert.match(css, /\.p-card\.pc-lead-list\s+\.request-filters\s+label:first-child\s*\{[^}]*flex-basis:\s*100%/);
  assert.match(css, /\.p-card\.pc-lead-list\s+\.request-filters\s+input[^}]*border:\s*1px solid/);
});

test("owner wait flag starts at 24 hours", () => {
  const now = Date.parse("2026-12-22T00:00:00Z");
  assert.equal(hasWaitedDay(new Date(now - 86400000).toISOString(), now), true);
  assert.equal(hasWaitedDay(new Date(now - 86399999).toISOString(), now), false);
  assert.equal(hasWaitedDay("invalid", now), false);
  const source = readFileSync(new URL("../app/portal/NewRequests.tsx", import.meta.url), "utf8");
  assert.equal(source.split("hasWaitedDay(card.updatedAt, now)").length - 1, 2);
  assert.ok(source.includes("setNow(Date.now())"));
});
