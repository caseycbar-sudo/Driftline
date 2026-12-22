import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as requestCore from "../app/request-core.ts";

// Exercise the actual form handler with isolated state and a fake HTTP response.
// No browser, database, or outbound request is involved.
const source = ts.transpileModule(readFileSync(new URL("../app/account/schedule/ScheduleForm.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

function find(element, predicate) {
  if (!React.isValidElement(element)) return null;
  if (predicate(element)) return element;
  for (const child of React.Children.toArray(element.props.children)) {
    const found = find(child, predicate);
    if (found) return found;
  }
  return null;
}

function fixture(respond, editId = 0, previousHistory = null) {
  const location = { pathname: "/account/schedule", search: "?ids=1,2" };
  const history = { state: previousHistory, replaceState(value) { this.state = value; } };
  const win = { location, history, addEventListener() {}, removeEventListener() {} };
  const state = [], calls = [];
  let cursor = 0;
  const useState = initial => {
    const index = cursor++;
    if (!(index in state)) state[index] = initial;
    return [state[index], value => { state[index] = typeof value === "function" ? value(state[index]) : value; }];
  };
  const componentModule = { exports: {} };
  const dependencies = {
    react: { useState, useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot() },
    "react/jsx-runtime": jsxRuntime,
    "next/link": props => React.createElement("a", props),
    "../DishBackdrop": () => null,
    "./DayPicker": () => null,
    "../../request-core": requestCore,
  };
  new Function("require", "module", "exports", "fetch", "window", source)(name => {
    assert.ok(name in dependencies, `Unexpected dependency ${name}`);
    return dependencies[name];
  }, componentModule, componentModule.exports, async (url, options) => {
    calls.push({ url, ...options, body: JSON.parse(options.body) });
    return respond();
  }, win);
  const props = {
    recipeIds: [1, 2], dishes: ["A", "B"], dessert: "", people: 2, planName: "2 meals for 2", priceCents: 20000,
    editId, initial: { windows: [{ date: "2027-01-12", from: "09:00", to: "12:00" }], address: "", kitchenNotes: "", accessNotes: "" },
    profile: { address: "1 Test St", city: "Astoria", accessNotes: "", kitchenNotes: "", gaps: [] },
    earliest: "2027-01-01", latest: "2027-02-01", unavailable: [], needsCard: false, backdrop: [],
  };
  const render = () => { cursor = 0; return componentModule.exports.default(props); };
  const submit = async () => {
    const form = render();
    const quote = find(form, el => el.type === "input" && el.props.required && el.props.type === "checkbox");
    quote.props.onChange({ target: { checked: true } });
    const policy = find(render(), el => el.type === "input" && el.props.required && el.props.type === "checkbox" && !el.props.checked);
    policy?.props.onChange({ target: { checked: true } });
    await find(render(), el => el.type === "form").props.onSubmit({ preventDefault() {} });
  };
  return { render, submit, calls, history, location };
}

for (const [editId, status, description] of [[0, 201, "scheduling request"], [7, 200, "change request"]]) {
  test(`successful ${description} replaces the form with a completion view`, async () => {
    const f = fixture(() => Response.json({ id: editId || 1 }, { status }), editId);
    assert.doesNotMatch(renderToStaticMarkup(f.render()), /all set/);
    await f.submit();
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, "/api/requests");
    assert.equal(f.calls[0].body.action, editId ? "change" : "create");
    assert.equal(f.calls[0].body.acceptedQuote, true);
    assert.equal(f.calls[0].body.acceptedPolicy, true);
    const view = f.render();
    const html = renderToStaticMarkup(view);
    assert.match(html, /<h1[^>]*tabindex="-1"[^>]*>You&#x27;re all set!/);
    assert.match(html, new RegExp(`We received your ${description}`));
    assert.match(html, /don&#x27;t need to provide any more information right now/);
    assert.match(html, /We will update you when your (visit is|requested changes are) confirmed/);
    assert.match(html, /href="\/account">Back to my account/);
    assert.doesNotMatch(html, /<form|Send request|Send change request/);
    let focused = false;
    find(view, el => el.type === "h1").props.ref({ focus() { focused = true; } });
    assert.equal(focused, true);
  });
}

for (const [description, respond, error] of [
  ["HTTP rejection", () => Response.json({ error: "Review your quote" }, { status: 409 }), /Review your quote/],
  ["network failure", () => { throw new Error("Connection lost"); }, /Connection lost/],
  ["invalid response", () => new Response("invalid", { status: 200 }), /role="alert"/],
]) {
  test(`${description} retains the form and allows retry without showing success`, async () => {
    const f = fixture(respond);
    await f.submit();
    assert.equal(f.history.state, null);
    const view = f.render();
    const html = renderToStaticMarkup(view);
    assert.match(html, /<form/);
    assert.match(html, /role="alert"/);
    assert.match(html, error);
    assert.doesNotMatch(html, /all set|Back to my account/);
    const button = find(view, el => el.type === "button" && React.Children.toArray(el.props.children).includes("Send request"));
    assert.equal(button.props.disabled, false);
  });
}

test("pending submission stays on the form until the response succeeds", async () => {
  let finish;
  const f = fixture(() => new Promise(resolve => { finish = resolve; }));
  const pending = f.submit();
  assert.match(renderToStaticMarkup(f.render()), /Sending…/);
  assert.doesNotMatch(renderToStaticMarkup(f.render()), /all set/);
  finish(Response.json({ id: 1 }, { status: 201 }));
  await pending;
  assert.match(renderToStaticMarkup(f.render()), /all set/);
});

test("a rejected submission can be retried and only the successful retry shows completion", async () => {
  let attempt = 0;
  const f = fixture(() => ++attempt === 1
    ? Response.json({ error: "Try again" }, { status: 409 })
    : Response.json({ id: 1 }, { status: 201 }));
  await f.submit();
  assert.match(renderToStaticMarkup(f.render()), /Try again/);
  await f.submit();
  assert.equal(f.calls.length, 2);
  assert.match(renderToStaticMarkup(f.render()), /all set/);
});

test("receipt survives reload but not a fresh or different entry", async () => {
  const first = fixture(() => Response.json({ id: 1 }, { status: 201 }));
  await first.submit();
  assert.equal(first.history.state.driftlineScheduleReceipt, "/account/schedule?ids=1,2");
  const reload = fixture(() => { throw new Error("unexpected call"); }, 0, first.history.state);
  assert.match(renderToStaticMarkup(reload.render()), /all set/);
  assert.equal(reload.calls.length, 0);
  const fresh = fixture(() => Response.json({ id: 1 }, { status: 201 }));
  assert.doesNotMatch(renderToStaticMarkup(fresh.render()), /all set/);
  reload.location.search = "?ids=3,4";
  assert.doesNotMatch(renderToStaticMarkup(reload.render()), /all set/);
});

test("history failure still shows a successful receipt", async () => {
  const f = fixture(() => Response.json({ id: 1 }, { status: 201 }));
  f.history.replaceState = () => { throw new Error("unavailable"); };
  await f.submit();
  assert.match(renderToStaticMarkup(f.render()), /all set/);
});
