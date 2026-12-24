import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as inquiryValidation from "../app/inquiry-validation.ts";

// Exercise the real display template with a synthetic provider and no network,
// preserving the database/API/admin's original internal event classification.
function setup() {
  const env = {
    RESEND_API_KEY: "local-fixture-only", NOTIFY_EMAIL: "owner@example.invalid",
    FROM_EMAIL: "Driftline Local <sender@example.invalid>",
    SITE_URL: "http://localhost", RESEND_API_URL: "http://mock.invalid/emails",
  };
  const messages = [];
  const fetchStub = async (url, init) => {
    assert.equal(url, env.RESEND_API_URL);
    messages.push(JSON.parse(init.body));
    return new Response('{"id":"fixture"}', { status: 200 });
  };
  const source = readFileSync(new URL("../app/notify.ts", import.meta.url), "utf8").replace(/import\.meta\.env\.DEV/g, "false");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", "fetch", compiled)((name) => {
    if (name === "cloudflare:workers") return { env };
    if (name === "./inquiry-validation") return inquiryValidation;
    throw Error(`Unexpected dependency ${name}`);
  }, mod, mod.exports, fetchStub);
  return { notify: mod.exports.notifyNewInquiry, messages };
}

for (const kind of ["general", "catering"]) {
  test(`customer event confirmation uses Private Events terms (${kind}), internal classification stays intact`, async () => {
    const { notify, messages } = setup();
    const checked = inquiryValidation.validateInquiry({
      inquiryType: kind, fullName: "Fictional Tester", email: "customer@example.invalid",
      location: "Astoria", guestCount: 16, preferredDate: "2027-01-10",
      occasion: "Catering", details: "Local fixture only",
    }, new Date("2026-12-23T19:00:00Z"));
    assert.equal(checked.ok, true);
    assert.equal(checked.inquiry.inquiryType, kind);
    assert.equal(await notify(checked.inquiry), true);
    assert.equal(messages.length, 2);
    const owner = messages.find((m) => m.to.includes("owner@example.invalid"));
    const customer = messages.find((m) => m.to.includes("customer@example.invalid"));
    assert.match(owner.subject, /catering/i, "owner classification stays unchanged");
    assert.equal(owner.reply_to, "customer@example.invalid");
    assert.match(customer.html, /a private event/i);
    assert.doesNotMatch(`${customer.subject} ${customer.html}`, /\bcatering\b/i);
    assert.equal(customer.reply_to, "owner@example.invalid");
  });
}
