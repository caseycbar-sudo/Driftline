import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PRICING, menuPackageName, menuPeopleFromName, parsePricing, readPricing } from "../app/pricing-core.ts";
import { menuStartingPrice, priceMenu, tierFor } from "../app/request-core.ts";

const on = { ...DEFAULT_PRICING, menu: { ...DEFAULT_PRICING.menu, enabled: true } };
const dish = (id, category) => ({ id, category });
const three = [dish(1, "Poultry"), dish(2, "Vegetarian"), dish(3, "Mains")];

test("menu pricing is off by default, so nothing changes until the owner switches it on", () => {
  assert.equal(DEFAULT_PRICING.menu.enabled, false);
  assert.equal(readPricing(JSON.stringify({ mealPrep: DEFAULT_PRICING.mealPrep, privateChef: DEFAULT_PRICING.privateChef })).menu.enabled, false);
});

test("a menu costs the visit fee plus every portion at its tier price", () => {
  const q = priceMenu(three, 2, on);
  assert.equal(q.portions, 12);
  assert.equal(q.visitFeeCents, 16000);
  assert.equal(q.extraEntreeCents, 0);
  assert.equal(q.totalCents, 16000 + 12 * 800);
});

test("premium categories and the dessert use their own tier", () => {
  assert.equal(tierFor(on, dish(9, "Seafood")).key, "premium");
  assert.equal(tierFor(on, dish(9, "Beef, Pork & Lamb")).key, "premium");
  assert.equal(tierFor(on, dish(9, "Desserts")).key, "dessert");
  assert.equal(tierFor(on, dish(9, "Something new")).key, "everyday");
  const q = priceMenu([dish(1, "Seafood"), dish(2, "Poultry"), dish(3, "Mains"), dish(4, "Desserts")], 1, on);
  assert.equal(q.totalCents, 16000 + 2 * 1200 + 2 * 800 + 2 * 800 + 2 * 600);
});

test("a single dish can be moved to another tier", () => {
  const custom = { ...on, menu: { ...on.menu, dishTier: { 1: "premium" } } };
  assert.equal(tierFor(custom, dish(1, "Poultry")).key, "premium");
});

test("each entrée past three adds a little to the visit fee", () => {
  const five = [...three, dish(4, "Poultry"), dish(5, "Poultry")];
  const q = priceMenu(five, 1, on);
  assert.equal(q.extraEntreeCents, 2 * 2000);
  assert.equal(q.totalCents, 16000 + 4000 + 10 * 800);
});

test("more people cost more food but the same visit fee", () => {
  const one = priceMenu(three, 1, on).totalCents;
  const five = priceMenu(three, 5, on).totalCents;
  assert.equal(five - one, 4 * 3 * 2 * 800);
});

test("invalid menus and household sizes have no price", () => {
  assert.equal(priceMenu(three.slice(0, 2), 2, on), null);
  assert.equal(priceMenu(three, 0, on), null);
  assert.equal(priceMenu(three, 9, on), null);
  assert.equal(priceMenu([...three, dish(4, "Desserts"), dish(5, "Desserts")], 2, on), null);
});

test("the start page's starting price is the minimum menu in the default tier", () => {
  assert.deepEqual(menuStartingPrice(on, 2), { portions: 12, totalCents: 16000 + 12 * 800 });
  assert.equal(menuStartingPrice(on, 12), null);
});

test("a menu package name carries the household size", () => {
  assert.equal(menuPackageName(3), "Menu for 3");
  assert.equal(menuPeopleFromName("Menu for 3"), 3);
  assert.equal(menuPeopleFromName("Weekly"), null);
  assert.equal(menuPeopleFromName("Menu for 3 extra"), null);
});

const form = (menu) => ({
  mealPrep: DEFAULT_PRICING.mealPrep.map((p) => ({ ...p, price: String(p.priceCents / 100) })),
  pantryKit: "9",
  privateChef: { perGuest: "175", minGuests: "6", smallTableMin: "1050" },
  ...(menu ? { menu } : {}),
});
const menuForm = {
  enabled: true,
  visitFee: "150",
  extraEntree: "15",
  tiers: [
    { key: "everyday", name: "Everyday", perPortion: "7.50" },
    { key: "premium", name: "Premium", perPortion: "11" },
  ],
  categoryTier: { Seafood: "premium", Desserts: "missing" },
  dishTier: { 4: "premium", x: "premium" },
};

test("the dashboard saves menu prices in dollars as cents and drops tiers that don't exist", () => {
  const r = parsePricing(form(menuForm));
  assert.equal(r.ok, true);
  assert.equal(r.pricing.menu.visitFeeCents, 15000);
  assert.equal(r.pricing.menu.tiers[0].perPortionCents, 750);
  assert.deepEqual(r.pricing.menu.categoryTier, { seafood: "premium" });
  assert.deepEqual(r.pricing.menu.dishTier, { 4: "premium" });
  assert.equal(r.pricing.menu.enabled, true);
});

test("an older dashboard page that sends no menu prices leaves the saved ones alone", () => {
  const r = parsePricing(form(), on);
  assert.equal(r.ok, true);
  assert.equal(r.pricing.menu.enabled, true);
});

test("bad menu prices are refused with a plain message", () => {
  assert.match(parsePricing(form({ ...menuForm, visitFee: "-1" })).error, /Visit fee/);
  assert.match(parsePricing(form({ ...menuForm, tiers: [] })).error, /tiers/);
  assert.match(parsePricing(form({ ...menuForm, tiers: [{ name: "A", perPortion: "1" }, { name: "a", perPortion: "2" }] })).error, /twice/);
});
