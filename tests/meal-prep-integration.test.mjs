import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import ts from "typescript";
import { DatabaseSync } from "node:sqlite";
import { earliestDate } from "../app/request-core.ts";
import { DEFAULT_PRICING } from "../app/pricing-core.ts";

// Execute actual route and billing modules with isolated, in-memory dependencies.
function loadModule(file, mocks, cache = new Map()) {
  const path = resolve(file);
  if (cache.has(path)) return cache.get(path);
  const loadedModule = { exports: {} };
  cache.set(path, loadedModule.exports);
  const source = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", source)(specifier => {
    if (specifier === "cloudflare:workers") return mocks[specifier];
    if (specifier === "next/server") return { NextResponse: { json: (body, options) => Response.json(body, options) } };
    const base = resolve(dirname(path), specifier);
    const target = existsSync(base + ".ts") ? base + ".ts" : base;
    const key = target.slice(resolve(".").length + 1);
    if (key in mocks) return mocks[key];
    if (!specifier.startsWith(".")) throw new Error("Unexpected dependency " + specifier);
    return loadModule(target, mocks, cache);
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const recipes = ["A", "B", "C", "D", "E", "Cake"].map((title, i) => ({
  id: i + 1, title, side: "meal-prep", category: i === 5 ? "Desserts" : "Poultry",
}));
const email = "mock@example.test";
const visit = {
  id: 7, serviceType: "meal_prep", packageName: "5 meals for 6", priceCents: 55000,
  dishes: recipes.map(r => r.title), customerEmail: email, groceryCents: 1200, receiptKey:"receipts/fixture",
  status: "scheduled", serviceDate: "2027-01-12", startTime: "10:00", endTime: "14:00", household: "Mock",
  chef: "Mock Chef", chefEmail: "", updatedAt: "version", requestId: 0,
};
const json = body => new Request("http://localhost/api/test", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const noop = async () => {};
const fixturePayment=(input,id="mock")=>({id,status:"COMPLETED",location_id:"fixture-location",customer_id:input.customerId,reference_id:input.referenceId,amount_money:{amount:input.amountCents,currency:"USD"},total_money:{amount:input.amountCents,currency:"USD"}});
function fixture() {
  let event = { ...visit }, request;
  let version = 0;
  const stamp = () => new Date(Date.now() - 10 * 60_000 + ++version).toISOString();
  const writes = [], payments = [], charges = [];
  const mocks = {
    "cloudflare:workers":{env:{BUCKET:{head:async key=>key?{size:100,httpMetadata:{contentType:"image/png"}}:null}}},
    "app/staff-auth.ts": { requireStaffRole: async () => ({ email }) },
    "app/auth.ts": { getUser: async () => ({ email, displayName: "Mock" }) },
    "db/cookbook.ts": { getCookbook: async () => recipes },
    "db/pricing.ts": { getPricing: async () => DEFAULT_PRICING },
    "db/schedule.ts": {
      VISIT_DEFAULTS: { ...visit, dishes: [], packageName: "", priceCents: 0 },
      getEvent: async () => ({ ...event }), listChefDay: async () => [],
      createEvent: async (_, fields) => { writes.push(fields); return event = { ...event, ...fields }; },
      createEventSeries: async (_,fields,dates)=>dates.map(date=>{const v={...event,...fields,serviceDate:date};writes.push(v);return event=v;}),
      patchEvent: async (_, fields) => { writes.push(fields); return event = { ...event, ...fields }; },
      approveRequestVisit: async (r, _, fields, existing, sameChef) => {
        if (request.updatedAt !== r.updatedAt || !["requested", "change_requested"].includes(request.status) || (existing && event.updatedAt !== existing.updatedAt)) return null;
        writes.push(fields); event = { ...event, ...fields, updatedAt: stamp(), requestId: r.id }; request = { ...request, updatedAt: stamp(), status: sameChef ? "scheduled" : "awaiting_chef", scheduleEventId: event.id }; return { ...event };
      },
      linkRequest: noop, setChefResponse: noop,
    },
    "db/private-chef.ts": { markInquiryBooked: noop, getInquiry: async () => ({ inquiryType: "meal_prep" }) },
    "app/visit-emails.ts": { notifyVisitChange: noop, prettyVisitDate: date => date },
    "app/request-emails.ts": { notifyRequestSubmitted: noop, notifyChefAssigned: noop, notifyChefReleased: noop },
    "db/customers.ts": { getCustomer: async () => ({ fullName: "Mock", phone: "5555555555" }), getOrCreateCustomer: async () => ({ fullName: "Mock", phone: "5555555555", streetAddress: "1 Mock St", city: "Astoria", dietaryNeeds: "", noAllergies: true }) },
    "db/staff.ts": { listStaff: async () => [{ email: "chef@example.test", role: "chef", status: "active", fullName: "Chef" }] },
    "db/requests.ts": { createRequest: async (_, fields) => request = { ...fields, id: 3, status: "requested", customerEmail: email, scheduleEventId: 0, updatedAt: stamp() }, getRequest: async () => ({ ...request }), patchRequest: async (_, fields, expected, cancelId) => { if (expected !== undefined && expected !== request.updatedAt || request.scheduleEventId && event.status === "completed") return null; if (cancelId) event = { ...event, status: "cancelled" }; return request = { ...request, ...fields, updatedAt: stamp() }; } },
    "db/availability.ts": { unavailableBetween: async () => [] },
    "db/messages.ts": {},
    "app/notify.ts": { escapeHtml: s => s, ownerEmails: () => [], publicSiteUrl: () => "http://localhost", sendEmail: async()=>true },
    "app/square.ts": {
      squareConfig: () => ({ environment: "sandbox",locationId:"fixture-location",base:"http://localhost" }),
      chargeCard: async input => { charges.push(input); return { ok: true, data: { payment: fixturePayment(input) } }; },
      findPaymentsByReference: async () => ({ ok: true, data: [] }),
      createPaymentLink: async () => ({ ok: true, data: { payment_link: { id: "link", order_id: "order", url: "http://localhost/mock" } } }),
    },
    "db/payments.ts": {
      listPaymentsForEvent: async () => payments, getVisitCharge: async () => payments.find(p => p.kind === "visit_charge") ?? null,
      getBillingProfile: async () => ({ environment: "sandbox", cardId: "card", squareCustomerId:"fixture-customer", autopayConsentAt: "yes" }),
      upsertVisitCharge: async input => { const existing = payments.find(p => p.kind === "visit_charge"); if (existing) return { ...existing }; const row = { ...input, id: 1, kind: "visit_charge", amountCents: input.serviceCents + input.groceryCents, updatedAt: stamp(), createdAt: stamp(), idempotencyKey: "visit-7-1" }; payments.push(row); return { ...row }; },
      createPayLinkRow: async input => { if (payments.some(p => p.kind === "pay_link" && ["pending","unknown","link_sent","paid"].includes(p.status))) return null; const row = { ...input, id: 2, kind: "pay_link", status: "pending", updatedAt: stamp() }; payments.push(row); return { ...row }; },
      getPayment: async id => ({ ...payments.find(p => p.id === id) }),
      claimPayment: async (id, from, to, patch = {}, expectedUpdatedAt) => { const row = payments.find(p => p.id === id); if (!row || !from.includes(row.status) || (expectedUpdatedAt !== undefined && row.updatedAt !== expectedUpdatedAt)) return null; Object.assign(row, patch, { status: to, updatedAt: stamp() }); return { ...row }; },
      updatePayment: async (id, patch) => Object.assign(payments.find(p => p.id === id), patch),
      claimPaymentNotice: async(id,kind)=>{const row=payments.find(p=>p.id===id),field=kind+"NoticeState";if(!row||row[field]!=="pending")return null;row[field]="sending";return {payment:{...row},claimTime:stamp()}},
      finishPaymentNotice:async(id,kind,_time,accepted)=>{payments.find(p=>p.id===id)[kind+"NoticeState"]=accepted?"accepted":"unknown"},
    },
  };
  return { mocks, writes, payments, charges, setEvent: value => event = value, setRequest: value => request = { ...value, updatedAt: stamp() } };
}

test("calendar rejects mismatched menu and legacy new bookings, accepts confirmed manual quote", async () => {
  const f = fixture();
  const route = loadModule("app/api/schedule/route.ts", f.mocks);
  assert.equal((await route.PATCH(json({ id: 7, dishes: ["A","B","C"], priceCents: 55000 }))).status, 400);
  assert.equal(f.writes.length, 0);
  assert.equal((await route.POST(json({ ...visit, packageName: "Weekly" }))).status, 400);
  assert.equal((await route.POST(json({ ...visit, inquiryId: 2, serviceType: "private_dinner" }))).status, 400);
  assert.equal((await route.PATCH(json({ id: 7, packageName: "3 meals for 6", dishes: ["A","B","C"], priceCents: 37000 }))).status, 200);
  assert.equal(f.writes.at(-1).priceCents, 37000);
  assert.equal((await route.POST(json({ ...visit, inquiryId: 2 }))).status, 201);
  assert.equal(f.writes.at(-1).priceCents, 55000);
  f.setEvent({ ...visit, status: "completed" });
  assert.equal((await route.PATCH(json({ id: 7, packageName: "3 meals for 6", dishes: ["A","B","C"], priceCents: 37000 }))).status, 409);
});

test("pending and failed stale charges never reach the card processor", async () => {
  const f = fixture();
  f.setEvent({ ...visit, status: "completed" });
  const billing = loadModule("app/billing.ts", f.mocks);
  for (const status of ["pending", "failed", "unknown"]) {
    const result = await billing.runVisitCharge({ id: 1, kind: "visit_charge", status, scheduleEventId: 7, customerEmail: email, serviceCents: 37000, groceryCents: 1200, amountCents: 38200 });
    assert.equal(result.outcome, "error");
  }
  const wrongSplit = await billing.runVisitCharge({ id: 1, kind: "visit_charge", status: "failed", scheduleEventId: 7, customerEmail: email, serviceCents: 55200, groceryCents: 1000, amountCents: 56200 });
  assert.equal(wrongSplit.outcome, "error");
  assert.equal(f.charges.length, 0);
});

test("completed meal prep pay link preserves the service and receipt split", async () => {
  const f = fixture();
  f.setEvent({ ...visit, status: "completed" });
  const billing = loadModule("app/billing.ts", f.mocks);
  const result = await billing.sendPayLink({ customerEmail: email, customerName: "Mock", description: "Visit", scheduleEventId: 7, createdBy: email, amountCents: 56200 });
  assert.equal(result.ok, true);
  const link = f.payments.find(p => p.kind === "pay_link");
  assert.equal(link.serviceCents, 55000);
  assert.equal(link.groceryCents, 1200);
  assert.equal(link.amountCents, 56200);
  assert.equal(f.payments[0].status, "canceled");
  const duplicate = await billing.sendPayLink({ customerEmail: email, customerName: "Mock", description: "Visit", scheduleEventId: 7, createdBy: email, amountCents: 56200 });
  assert.equal(duplicate.ok, false);
});

test("customer quote persists and approval copies the validated menu and price", async () => {
  const f = fixture();
  f.mocks["app/square.ts"].squareConfig = () => null;
  const customer = loadModule("app/api/requests/route.ts", f.mocks);
  const admin = loadModule("app/api/admin/requests/route.ts", f.mocks);
  const date = earliestDate(Date.now() + 86400000);
  const input = { action: "create", people: 6, recipeIds: [1,2,3,4,5,6], windows: [{ date, from: "10:00", to: "14:00" }], acceptedPolicy: true, acceptedQuote: true, city: "Astoria", quotedServiceCents: 55000 };
  assert.equal((await customer.POST(json({ ...input, quotedServiceCents: 37000 }))).status, 409);
  assert.equal((await customer.POST(json({ ...input, acceptedQuote: false }))).status, 409);
  const result = await customer.POST(json(input));
  assert.equal(result.status, 201);
  const saved = await result.json();
  assert.equal(saved.packageName, "5 meals for 6");
  assert.equal(saved.priceCents, 55000);
  assert.deepEqual(saved.dishes, recipes.map(r => r.title));
  const approved = await admin.POST(json({ id: saved.id, expectedUpdatedAt: (await f.mocks["db/requests.ts"].getRequest()).updatedAt, action: "approve", date, startTime: "10:00", chefEmail: "chef@example.test" }));
  assert.equal(approved.status, 200);
  assert.equal(f.writes.at(-1).priceCents, 55000);
  assert.deepEqual(f.writes.at(-1).dishes, saved.dishes);
});

test("calculator handoff preserves both dimensions through the sign-in return URL", async () => {
  const { mealPrepPlanPath, quoteBookedMealPrep } = await import("../app/pricing-core.ts");
  const { signInPath } = await import("../app/auth-core.ts");
  const path = mealPrepPlanPath(5, 6);
  const signIn = new URL(signInPath(path), "http://localhost");
  const plan = new URL(signIn.searchParams.get("return_to"), "http://localhost");
  assert.equal(plan.pathname, "/account/plan");
  assert.equal(quoteBookedMealPrep(Number(plan.searchParams.get("meals")), Number(plan.searchParams.get("people"))).totalCents, 55000);
});

test("rescheduling a booked menu requires the proposed quote and preserves the visit until approval", async () => {
  const f = fixture();
  f.mocks["app/square.ts"].squareConfig = () => null;
  const date = earliestDate(Date.now() + 3 * 86400000);
  f.setEvent({ ...visit, requestId: 3, serviceDate: date, chefEmail: "chef@example.test" });
  f.setRequest({ id: 3, customerEmail: email, status: "scheduled", scheduleEventId: 7, dishes: visit.dishes, packageName: visit.packageName, priceCents: visit.priceCents, people: 6 });
  const customer = loadModule("app/api/requests/route.ts", f.mocks);
  const admin = loadModule("app/api/admin/requests/route.ts", f.mocks);
  const input = { action: "change", id: 3, people: 6, recipeIds: [1,2,3], windows: [{ date, from: "10:00", to: "14:00" }], acceptedPolicy: true, acceptedQuote: true, city: "Astoria", quotedServiceCents: 37000 };
  assert.equal((await customer.POST(json({ ...input, quotedServiceCents: 55000 }))).status, 409);
  const result = await customer.POST(json(input));
  assert.equal(result.status, 200);
  const changed = await result.json();
  assert.equal(changed.status, "change_requested");
  assert.equal(changed.priceCents, 37000);
  assert.equal(changed.visit.priceCents, 55000);
  assert.equal(f.writes.length, 0);
  assert.equal((await admin.POST(json({ id: 3, expectedUpdatedAt: (await f.mocks["db/requests.ts"].getRequest()).updatedAt, action: "approve", date, startTime: "10:00", chefEmail: "chef@example.test" }))).status, 200);
  assert.equal(f.writes.at(-1).priceCents, 37000);
  assert.deepEqual(f.writes.at(-1).dishes, ["A", "B", "C"]);
});

test("simultaneous approvals produce one visit; completed request cannot be cancelled", async () => {
  const f = fixture();
  const date = earliestDate(Date.now() + 3 * 86400000);
  f.setRequest({ ...visit, id: 3, status: "requested", scheduleEventId: 0, people: 6, windows:[{date,from:"10:00",to:"14:00"}] });
  const admin = loadModule("app/api/admin/requests/route.ts", f.mocks);
  const input = { id: 3, expectedUpdatedAt: (await f.mocks["db/requests.ts"].getRequest()).updatedAt, action: "approve", date, startTime: "10:00", chefEmail: "chef@example.test" };
  const results = await Promise.all([admin.POST(json(input)), admin.POST(json(input))]);
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  assert.equal(f.writes.length, 1);
  f.setEvent({ ...visit, status: "completed" });
  assert.equal((await admin.POST(json({ id: 3, action: "cancel" }))).status, 409);
});

test("an old processor timeout cannot overwrite a successful retry", async () => {
  const f = fixture();
  f.setEvent({ ...visit, status: "completed" });
  const billing = loadModule("app/billing.ts", f.mocks);
  let finish, started;
  const waiting = new Promise(resolve => { started = resolve; });
  f.mocks["app/square.ts"].chargeCard = async input => {
    f.charges.push(input);
    if (f.charges.length === 1) { started(); return new Promise(resolve => { finish = resolve; }); }
    return { ok: true, data: { payment: fixturePayment(input,"paid") } };
  };
  const first = billing.chargeCompletedVisit(7);
  await waiting;
  // The original processing timestamp is old enough to permit a same-key retry.
  const retry = { ...f.payments[0] };
  assert.equal((await billing.runVisitCharge(retry)).outcome, "paid");
  finish({ ok: false, definite: false, message: "timeout" });
  assert.equal((await first).outcome, "already");
  assert.equal(f.payments[0].status, "paid");
  assert.equal(f.charges[0].idempotencyKey, f.charges[1].idempotencyKey);
});

test("concurrent payment link creation only reaches Square once", async () => {
  const f = fixture();
  f.setEvent({ ...visit, status: "completed" });
  const billing = loadModule("app/billing.ts", f.mocks);
  const input = { customerEmail: email, customerName: "Mock", description: "Visit", scheduleEventId: 7, createdBy: email, amountCents: 56200 };
  const results = await Promise.all([billing.sendPayLink(input), billing.sendPayLink(input)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(f.payments.filter(p => p.kind === "pay_link").length, 1);
});

test("link deletion with uncertain settlement keeps replacement billing blocked", async () => {
  const f = fixture();
  f.setEvent({ ...visit, status: "completed" });
  const square = f.mocks["app/square.ts"];
  square.deletePaymentLink = async () => ({ ok: true });
  let removed=false;square.deletePaymentLink=async()=>{removed=true;return {ok:true}};
  square.retrieveOrder=async()=>removed?{ok:false}:{ok:true,data:{order:{id:"order",state:"OPEN",location_id:"fixture-location",total_money:{amount:56200,currency:"USD"},tenders:[]}}};
  const billing = loadModule("app/billing.ts", f.mocks);
  const input = { customerEmail: email, customerName: "Mock", description: "Visit", scheduleEventId: 7, createdBy: email, amountCents: 56200 };
  assert.equal((await billing.sendPayLink(input)).ok, true);
  const admin = loadModule("app/api/admin/billing/route.ts", f.mocks);
  assert.equal((await admin.POST(json({ action: "cancel", id: 2 }))).status, 409);
  assert.equal(f.payments[1].status, "unknown");
  assert.equal((await billing.sendPayLink(input)).ok, false);
});

test("actual scheduling SQL serializes approval, customer edits, completion and cancellation", async () => {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("drizzle").filter(file => file.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync("drizzle/" + file, "utf8"));
  }
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const stmt = sqlite.prepare(sql);
        return {
          async first() { return stmt.get(...args) ?? null; },
          async run() { const result = stmt.run(...args); return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } }; },
        };
      } };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  };
  const mocks = { "cloudflare:workers": { env: { DB: db } } };
  const requests = loadModule("db/requests.ts", mocks);
  const schedule = loadModule("db/schedule.ts", mocks);
  const r = await requests.createRequest(email, { recipeIds: [1,2], dishes: ["A","B"], people: 2, packageName: "2 meals for 2", priceCents: 20000, address: "Mock", city: "Astoria", windows: [], accessNotes: "", kitchenNotes: "" });
  sqlite.prepare("INSERT INTO staff_profiles(email,full_name,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(email,"Mock Chef","chef","active","2026-01-01","2026-01-01");
  const fields = { ...schedule.VISIT_DEFAULTS, ...visit, chefEmail: email, dishes: r.dishes, packageName: r.packageName, priceCents: r.priceCents };
  const changed = await requests.patchRequest(r.id, { people: 3, priceCents: 22000 }, r.updatedAt);
  assert.equal(await schedule.approveRequestVisit(r, email, fields, null, false, ""), null);
  const approved = await schedule.approveRequestVisit(changed, email, { ...fields, priceCents: 22000 }, null, false, "");
  assert.ok(approved);
  assert.equal(await schedule.approveRequestVisit(changed, email, fields, null, false, ""), null);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM schedule_events").get().n, 1);
  assert.equal(await schedule.acceptRequestVisit(approved,await requests.getRequest(r.id)),true);
  const accepted=await schedule.getEvent(approved.id);
  const edited = await schedule.patchEvent(approved.id, { priceCents: 24000 }, accepted.updatedAt);
  assert.equal(await schedule.completeVisit(approved.id, email, ["scheduled"], { cents: 0, receiptKey: "" }, accepted.updatedAt), false);
  assert.equal(await schedule.completeVisit(approved.id, email, ["scheduled"], { cents: 0, receiptKey: "" }, edited.updatedAt), true);
  const booked = await requests.getRequest(r.id);
  assert.equal(await requests.patchRequest(r.id, { status: "cancelled" }, booked.updatedAt, approved.id), null);
  assert.equal((await schedule.getEvent(approved.id)).status, "completed");
  assert.equal(await schedule.patchEvent(approved.id, { status: "cancelled" }), null);
  sqlite.close();
});

test("chef reload uses new booked portions and retains editable dish overrides by title", async () => {
  const { visitDishPortions } = await import("../app/portal/grocery-list.ts");
  const overrides = { A: 9 };
  assert.equal(visitDishPortions({ title: "A", servings: 2 }, overrides, true), 2);
  assert.equal(visitDishPortions({ title: "A", servings: 6 }, overrides, true), 6);
  assert.equal(visitDishPortions({ title: "B", servings: 6 }, overrides, false), 6);
  assert.equal(visitDishPortions({ title: "A", servings: 6 }, overrides, false), 9);
});

test("approval loses safely when a customer edits while the admin validates", async () => {
  const f = fixture();
  const date = earliestDate(Date.now() + 3 * 86400000);
  f.setRequest({ ...visit, id: 3, status: "requested", scheduleEventId: 0, people: 6, windows:[{date,from:"10:00",to:"14:00"}] });
  const original = await f.mocks["db/requests.ts"].getRequest();
  let entered, release;
  const waiting = new Promise(resolve => { entered = resolve; });
  f.mocks["db/cookbook.ts"].getCookbook = async () => { entered(); await new Promise(resolve => { release = resolve; }); return recipes; };
  const admin = loadModule("app/api/admin/requests/route.ts", f.mocks);
  const approval = admin.POST(json({ id: 3, expectedUpdatedAt: original.updatedAt, action: "approve", date, startTime: "10:00", chefEmail: "chef@example.test" }));
  await waiting;
  await f.mocks["db/requests.ts"].patchRequest(3, { priceCents: 37000 }, original.updatedAt);
  release();
  assert.equal((await approval).status, 409);
  assert.equal(f.writes.length, 0);
});

test("payment settling during link deletion remains paid and blocks replacement", async () => {
  const f = fixture();
  f.setEvent({ ...visit, status: "completed" });
  const square = f.mocks["app/square.ts"];
  let deleted = false;
  square.deletePaymentLink = async () => { deleted = true; return { ok: true }; };
  square.retrieveOrder = async () => ({ ok: true, data: { order: { id:"order",location_id:"fixture-location",total_money:{amount:56200,currency:"USD"},state: deleted ? "COMPLETED" : "OPEN", tenders: deleted ? [{ payment_id: "paid" }] : [] } } });
  square.retrievePayment = async () => ({ ok: true, data: { payment: { id: "paid", status: "COMPLETED",order_id:"order",location_id:"fixture-location",amount_money:{amount:56200,currency:"USD"},total_money:{amount:56200,currency:"USD"} } } });
  const billing = loadModule("app/billing.ts", f.mocks);
  const input = { customerEmail: email, customerName: "Mock", description: "Visit", scheduleEventId: 7, createdBy: email, amountCents: 56200 };
  assert.equal((await billing.sendPayLink(input)).ok, true);
  const admin = loadModule("app/api/admin/billing/route.ts", f.mocks);
  assert.equal((await admin.POST(json({ action: "cancel", id: 2 }))).status, 409);
  assert.equal(f.payments[1].status, "paid");
  assert.equal((await billing.sendPayLink(input)).ok, false);
});

test("billing refuses missing grocery receipt object before any provider attempt",async()=>{
 const f=fixture();f.setEvent({...visit,status:"completed",receiptKey:""});const b=loadModule("app/billing.ts",f.mocks);
 assert.match((await b.chargeCompletedVisit(7)).message,/receipt is missing/);assert.equal(f.charges.length,0);assert.equal(f.payments.length,0);
 f.setEvent({...visit,status:"completed"});f.mocks["cloudflare:workers"].env.BUCKET.head=async()=>null;
 assert.equal((await b.chargeCompletedVisit(7)).outcome,"error");assert.equal((await b.sendPayLink({customerEmail:email,customerName:"Mock",description:"Visit",scheduleEventId:7,createdBy:email,amountCents:56200})).ok,false);assert.equal(f.charges.length,0);
});

test("strict processor mismatches stay unknown; known mismatched payment cannot trigger another charge",async()=>{
 for(const patch of [{amount_money:{amount:1,currency:"USD"}},{total_money:{amount:56200,currency:"CAD"}},{location_id:"other-location"},{reference_id:"other-visit"},{customer_id:"other-customer"}]){
  const f=fixture();f.setEvent({...visit,status:"completed"});let bad;f.mocks["app/square.ts"].chargeCard=async input=>{f.charges.push(input);bad={...fixturePayment(input),...patch};return {ok:true,data:{payment:bad}}};f.mocks["app/square.ts"].retrievePayment=async()=>({ok:true,data:{payment:bad}});
  const b=loadModule("app/billing.ts",f.mocks);assert.equal((await b.chargeCompletedVisit(7)).outcome,"error");assert.equal(f.payments[0].status,"unknown");assert.equal(f.payments[0].receiptNoticeState,undefined);assert.equal((await b.runVisitCharge({...f.payments[0]})).outcome,"error");assert.equal(f.charges.length,1);
 }
});

test("ambiguous charge never reconstructs old key after replacement card/identity or revoked consent",async()=>{
 const f=fixture();f.setEvent({...visit,status:"completed"});f.mocks["app/square.ts"].chargeCard=async input=>{f.charges.push(input);return {ok:false,definite:false,message:"timeout"}};
 const b=loadModule("app/billing.ts",f.mocks);assert.equal((await b.chargeCompletedVisit(7)).outcome,"error");assert.equal(f.payments[0].squareCustomerId,"fixture-customer");assert.equal(f.payments[0].cardId,"card");f.mocks["db/payments.ts"].getBillingProfile=async()=>({environment:"sandbox",cardId:"replacement",squareCustomerId:"different",autopayConsentAt:"yes"});assert.equal((await b.runVisitCharge({...f.payments[0]})).outcome,"error");assert.equal(f.charges.length,1);
});

test("customer receipt rejection is recorded unknown without repeating charge or mail; pending can recover once",async()=>{
 const f=fixture();f.setEvent({...visit,status:"completed"});const sent=[];f.mocks["app/notify.ts"].sendEmail=async m=>{sent.push(m.subject);return false};const b=loadModule("app/billing.ts",f.mocks);
 assert.equal((await b.chargeCompletedVisit(7)).outcome,"paid");assert.equal(f.payments[0].receiptNoticeState,"unknown");assert.equal(sent.length,1);await b.runVisitCharge({...f.payments[0]});assert.equal(f.charges.length,1);assert.equal(sent.length,1);assert.equal((await b.recoverPaymentNotice(1)).ok,false);
 f.payments[0].receiptNoticeState="pending";f.mocks["app/notify.ts"].sendEmail=async m=>{sent.push(m.subject);return true};await b.recoverPaymentNotice(1);assert.equal(f.payments[0].receiptNoticeState,"accepted");assert.equal((await b.recoverPaymentNotice(1)).ok,false);assert.equal(sent.length,2);
});

test("pay link exact order verification and unknown mail, no duplicate links or invoice mail",async()=>{
 const f=fixture();f.setEvent({...visit,status:"completed"});const sent=[];f.mocks["app/notify.ts"].sendEmail=async m=>{sent.push(m.subject);return false};const b=loadModule("app/billing.ts",f.mocks);const input={customerEmail:email,customerName:"Mock",description:"Visit",scheduleEventId:7,createdBy:email,amountCents:56200};assert.equal((await b.sendPayLink(input)).ok,true);assert.equal(f.payments[1].status,"link_sent");assert.equal(f.payments[1].invoiceNoticeState,"unknown");assert.equal(sent.length,1);
 f.mocks["app/square.ts"].retrieveOrder=async()=>({ok:true,data:{order:{id:"order",location_id:"fixture-location",total_money:{amount:56200,currency:"USD"},state:"OPEN",tenders:[]}}});await b.refreshPayLink(2);assert.equal(sent.length,1);assert.equal((await b.sendPayLink(input)).ok,false);
 f.mocks["app/square.ts"].retrieveOrder=async()=>({ok:true,data:{order:{id:"order",location_id:"fixture-location",total_money:{amount:1,currency:"USD"},state:"COMPLETED",tenders:[{payment_id:"wrong"}]}}});await b.refreshPayLink(2);assert.equal(f.payments[1].status,"unknown");assert.equal((await b.resolveByHand(2,"failed")).ok,false);assert.equal((await b.sendPayLink(input)).ok,false);
});
