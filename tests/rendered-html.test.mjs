import assert from "node:assert/strict";
import test from "node:test";

import { startBuiltWorker } from "./worker-harness.mjs";

async function renderPage(worker, path) {
  const response = await worker.fetch(path, { headers: { accept: "text/html" } });
  assert.equal(response.status, 200, `${path} should return 200`);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  // A complete server-rendered document with an RSC payload to hydrate from,
  // so a blank or error-boundary render fails instead of passing on an empty 200.
  assert.match(html, /^<!DOCTYPE html><html lang="en">/i);
  assert.match(html, /__VINEXT_RSC_DONE__=true/);
  assert.match(
    html,
    /<meta(?=[^>]*\bname=["']description["'])(?=[^>]*\bcontent=["'][^"']+["'])[^>]*>/i,
  );
  return html;
}

test("the built worker server-renders the public pages", async () => {
  const worker = await startBuiltWorker();
  try {
    const home = await renderPage(worker, "/");
    assert.match(home, /<title>Private Chef &amp; In-Home Meal Prep in Astoria, OR \| Driftline<\/title>/i);
    assert.match(home, /Your personal chef\./);
    assert.match(home, /I need help with meals throughout the week/);
    assert.match(home, /I(&#x27;|&apos;|')m not sure yet/);
    assert.match(home, /property="og:image" content="https:\/\/www\.driftlineprovisions\.com\/gallery\/scallops\.webp"/);
    assert.match(home, /Astoria Sunday Market/);
    assert.match(home, /The Chowder Stop/);
    assert.match(home, /"@type":"Organization"/);
    assert.match(home, /\/brand\/driftline-logo-dark\.png/);
    assert.doesNotMatch(home, /"@type":"LocalBusiness"/);
    assert.match(home, /href="\/catering"/);
    assert.match(home, /href="\/meal-prep"/);
    // The logo is served from this site, not hot-linked from Squarespace.
    assert.match(home, /\/brand\/driftline-logo-reversed\.webp/);
    assert.doesNotMatch(home, /squarespace-cdn\.com/);

    const mealPrep = await renderPage(worker, "/meal-prep");
    assert.match(mealPrep, /In-home meal prep\./i);
    assert.match(mealPrep, /From \$200 per visit, plus groceries/);
    assert.match(mealPrep, /Talk to Casey/);
    assert.match(mealPrep, /"@type":"Service"/);
    const estimate = mealPrep.match(/<details(?=[^>]*id="pricing")[^>]*>/)?.[0];
    assert.ok(estimate, "optional estimate must be present in server-rendered HTML");
    assert.doesNotMatch(estimate, /\bopen(?:=|\s|>)/, "the estimate is collapsed by default");
    assert.match(mealPrep, /People per meal/);
    assert.match(mealPrep, /2 meals for 2(?:<!-- -->)? · (?:<!-- -->)?\$200/);
    // The estimate derives packageName from the validated quote and sends it in
    // the JSON request, rather than trusting a hidden editable HTML field.
    // These are the customer-entered fields of the optional availability form.
    for (const name of ["fullName", "email", "zip", "serviceFor"]) {
      assert.match(mealPrep, new RegExp(`name="${name}"`), `meal prep form is missing ${name}`);
    }

    const catering = await renderPage(worker, "/catering");
    assert.match(catering, /Private gatherings,/);
    assert.match(catering, /id="request"/);
    assert.match(catering, /name="guestCount"/);
    assert.match(catering, /"@type":"Service"/);

    const privateChef = await renderPage(worker, "/private-chef");
    assert.match(privateChef, /id="inquire"/);
    assert.match(privateChef, /"@type":"Service"/);
    assert.match(privateChef, /<img[^>]+src="\/gallery\/scallops\.webp"/);

    const story = await renderPage(worker, "/our-story");
    assert.match(story, /The Chowder Stop/);

    const market = await renderPage(worker, "/sunday-market");
    assert.match(market, /12th Street/);

    const contact = await renderPage(worker, "/contact");
    assert.match(contact, /name="details"/);
    const contactForm = contact.match(/<form[^>]*class="cv-form"[\s\S]*?<\/form>/)?.[0];
    assert.ok(contactForm);
    const required = [...contactForm.matchAll(/<input(?=[^>]*\brequired\b)(?=[^>]*name="([^"]+)")[^>]*>/g)].map((m) => m[1]).sort();
    assert.deepEqual(required, ["email", "fullName"], "a conversational lead requires only name and email");
    assert.doesNotMatch(contactForm, /<input[^>]*type="date"[^>]*required/, "first contact does not require a date");

    // Every public page shares the same header, with links to each page.
    for (const html of [home, mealPrep, catering, privateChef, story, market, contact]) {
      for (const href of ["/private-chef", "/catering", "/meal-prep", "/sunday-market", "/our-story", "/contact"]) {
        assert.match(html, new RegExp(`class="dp-nav[^"]*"[\\s\\S]*href="${href}"`), `missing ${href} in header`);
      }
    }
  } finally {
    await worker.dispose();
  }
});

test("old Squarespace addresses forward to the new pages", async () => {
  const worker = await startBuiltWorker();
  try {
    for (const [from, to] of [["/privatechef", "/private-chef"], ["/new-page", "/private-chef"], ["/new-page-1", "/catering"], ["/new-page-2", "/contact"]]) {
      const response = await worker.fetch(from, { redirect: "manual" });
      assert.ok([301, 307, 308].includes(response.status), `${from} returned ${response.status}`);
      assert.match(response.headers.get("location") ?? "", new RegExp(`${to}$`));
    }
  } finally {
    await worker.dispose();
  }
});

test("sign-in pages render and work without JavaScript", async () => {
  const worker = await startBuiltWorker();
  try {
    const signin = await renderPage(worker, "/signin?return_to=%2Fchef");
    assert.match(signin, /<form(?=[^>]*method="post")(?=[^>]*action="\/api\/auth\/password")[^>]*>/);
    assert.match(signin, /name="password"/);
    assert.match(signin, /href="\/signin\?return_to=%2Fchef&amp;mode=email"/);
    assert.match(signin, /name="returnTo" value="\/chef"/);
    const emailMode = await renderPage(worker, "/signin?return_to=%2Fchef&mode=email");
    assert.match(emailMode, /<form(?=[^>]*method="post")(?=[^>]*action="\/api\/auth\/request")[^>]*>/);
    assert.match(emailMode, /href="\/signin\?return_to=%2Fchef"/);
    assert.match(emailMode, /name="returnTo" value="\/chef"/);
    assert.match(signin, /Driftline team/);
    assert.doesNotMatch(signin, /chatgpt/i);

    // An off-site return path is dropped before it reaches the form.
    const evil = await renderPage(worker, "/signin?return_to=%2F%2Fevil.com");
    assert.match(evil, /name="returnTo" value="\/"/);

    // Opening an emailed link must not sign anyone in by itself (mail scanners open links).
    const token = "A".repeat(43);
    const verify = await renderPage(worker, `/auth/verify?token=${token}`);
    assert.match(verify, /<form(?=[^>]*method="post")(?=[^>]*action="\/api\/auth\/verify")[^>]*>/);
    assert.match(verify, new RegExp(`name="token" value="${token}"`));
    const broken = await renderPage(worker, "/auth/verify?token=not-a-token");
    assert.match(broken, /isn(&#x27;|')t valid/);
    assert.doesNotMatch(broken, /name="token"/);

    // Another website can't complete a sign-in or request links on a visitor's behalf.
    for (const path of ["/api/auth/verify", "/api/auth/request", "/api/auth/password"]) {
      const cross = await worker.fetch(path, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example", "sec-fetch-site": "cross-site" },
        body: new URLSearchParams({ token, email: "a@example.com" }),
      });
      await cross.arrayBuffer();
      assert.ok([303, 403].includes(cross.status), `${path} cross-site returned ${cross.status}`);
      assert.doesNotMatch(cross.headers.get("set-cookie") ?? "", /dl_session=[A-Za-z0-9_-]/);
      if (cross.status === 303) assert.doesNotMatch(cross.headers.get("location") ?? "", /sent=1/);
    }

    const out = await worker.fetch("/signout?return_to=https%3A%2F%2Fevil.com", { redirect: "manual" });
    assert.equal(out.status, 303);
    assert.equal(new URL(out.headers.get("location"), "http://localhost").pathname, "/");
    assert.match(out.headers.get("set-cookie") ?? "", /dl_session=;.*Max-Age=0/);
  } finally {
    await worker.dispose();
  }
});

test("search basics: titles, main address, sitemap, robots, not-found", async () => {
  const worker = await startBuiltWorker();
  try {
    const titles = new Set(), descriptions = new Set();
    for (const path of ["/", "/private-chef", "/catering", "/meal-prep", "/sunday-market", "/our-story", "/contact", "/cookbook", "/cookbook?side=private-chef", "/disclosures", "/faq"]) {
      const html = await renderPage(worker, path);
      const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
      assert.ok(title && !titles.has(title), `${path} needs its own title (got "${title}")`);
      titles.add(title);
      const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1] ?? "";
      assert.ok(description && !descriptions.has(description), `${path} requires its own description`);
      descriptions.add(description);
      assert.equal((html.match(/<h1(?:>| )/g)??[]).length, 1, `${path} has one descriptive H1`);
      assert.match(html, /property="og:image" content="https:\/\/www\.driftlineprovisions\.com\//);
      assert.match(html, /name="twitter:card" content="summary_large_image"/);
      const canonical = `https://www.driftlineprovisions.com${path === "/" ? "/" : path}`;
      assert.ok(html.includes(`<link rel="canonical" href="${canonical}"`), `${path} canonical`);
      assert.doesNotMatch(html, /name="robots" content="noindex/, `${path} must be indexable`);
    }

    const robots = await (await worker.fetch("/robots.txt")).text();
    assert.match(robots, /Disallow: \/account/);
    const groups = robots.split(/\n\s*\n/).filter(x=>x.includes("User-Agent:"));
    const group = name => groups.find(x => x.includes(`User-Agent: ${name}\n`));
    for (const agent of ["*", "OAI-SearchBot", "GPTBot"]) {
      const rules=group(agent);
      assert.ok(rules, `${agent} rules present`);
      for (const path of ["/account","/chef","/staff","/portal","/auth/","/api/","/signout"]) assert.ok(rules.includes(`Disallow: ${path}\n`) || rules.endsWith(`Disallow: ${path}`), `${agent} blocks ${path}`);
    }
    assert.ok(group("OAI-SearchBot").includes("Allow: /api/dish-photo/"));
    assert.ok(group("*").includes("Allow: /api/dish-photo/"));
    assert.ok(!group("GPTBot").includes("/api/dish-photo/"),"training access unchanged");
    assert.ok(group("GPTBot").includes("Disallow: /signin"));
    assert.ok(!group("*").includes("Disallow: /signin"),"public sign-in is crawlable so noindex can be read");
    assert.match(robots, /Sitemap: https:\/\/www\.driftlineprovisions\.com\/sitemap\.xml/);
    const sitemap = await (await worker.fetch("/sitemap.xml")).text();
    assert.match(sitemap, /<loc>https:\/\/www\.driftlineprovisions\.com\/private-chef<\/loc>/);
    assert.match(sitemap, /<loc>https:\/\/www\.driftlineprovisions\.com\/<\/loc>/);
    assert.ok(sitemap.includes("<loc>https://www.driftlineprovisions.com/cookbook?side=private-chef</loc>"));
    assert.doesNotMatch(sitemap, /account|portal|signin|\/start/);

    const missing = await worker.fetch("/an-old-squarespace-page", { headers: { accept: "text/html" } });
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /drifted/);

    const start = await worker.fetch("/start", { redirect: "manual" });
    assert.equal(start.status, 200);
    const startHtml=await start.text();
    assert.match(startHtml, /Get started/);
    assert.match(startHtml, /name="robots" content="noindex/);
    const dinnerRecipe = await renderPage(worker,"/cookbook?side=private-chef&recipe=999999");
    assert.ok(dinnerRecipe.includes('<link rel="canonical" href="https://www.driftlineprovisions.com/cookbook?side=private-chef"'));
    assert.doesNotMatch(dinnerRecipe, /"@type":"Recipe"/, 'collection is not a dedicated recipe result');
    const contact = await renderPage(worker,"/contact?about=weekly");
    assert.ok(contact.includes('<link rel="canonical" href="https://www.driftlineprovisions.com/contact"'));

    const apex = await worker.fetch("http://driftlineprovisions.com/privatechef?ref=card", { redirect: "manual" });
    assert.equal(apex.status, 301);
    assert.equal(apex.headers.get("location"), "https://www.driftlineprovisions.com/privatechef?ref=card");
  } finally {
    await worker.dispose();
  }
});

test("questions page answers without JavaScript and is marked up for search", async () => {
  const worker = await startBuiltWorker();
  try {
    const html = await renderPage(worker, "/faq");
    assert.match(html, /<details>/);
    assert.match(html, /How far ahead should I book\?/);
    assert.match(html, /"@type":"FAQPage"/);
    assert.doesNotMatch(html, /deposit of|% deposit|refund within/i, "no invented payment policy");
  } finally {
    await worker.dispose();
  }
});

test("the message APIs refuse visitors who are not signed in", async () => {
  const worker = await startBuiltWorker();
  try {
    const checks = [
      ["GET", "/api/requests/messages?id=1", 401],
      ["POST", "/api/requests/messages", 401],
      ["GET", "/api/admin/messages", 403],
      ["POST", "/api/admin/messages", 403],
    ];
    for (const [method, path, status] of checks) {
      const response = await worker.fetch(path, { method, headers: { "content-type": "application/json" }, ...(method === "POST" ? { body: JSON.stringify({ id: 1, body: "hi" }) } : {}) });
      await response.arrayBuffer();
      assert.equal(response.status, status, `${method} ${path}`);
    }
    const cross = await worker.fetch("/api/requests/messages", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body: JSON.stringify({ id: 1, body: "hi" }) });
    await cross.arrayBuffer();
    assert.equal(cross.status, 403);
  } finally {
    await worker.dispose();
  }
});

test("the password APIs refuse visitors who are not signed in and cross-site posts", async () => {
  const worker = await startBuiltWorker();
  try {
    const json = { "content-type": "application/json" };
    const get = await worker.fetch("/api/account/password");
    await get.arrayBuffer();
    assert.equal(get.status, 401);
    const post = await worker.fetch("/api/account/password", { method: "POST", headers: json, body: JSON.stringify({ action: "set", password: "blue heron lantern" }) });
    await post.arrayBuffer();
    assert.equal(post.status, 401);
    // The local test worker occasionally restarts under a POST ("Please try sending the request again"); retry that, nothing else.
    let cross;
    for (let attempt = 0; attempt < 4; attempt++) {
      cross = await worker.fetch("/api/auth/password", { method: "POST", headers: { ...json, origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body: JSON.stringify({ email: "a@b.co", password: "x" }) });
      await cross.arrayBuffer();
      if (cross.status !== 503) break;
    }
    assert.equal(cross.status, 403);
    const empty = await worker.fetch("/api/auth/password", { method: "POST", headers: json, body: JSON.stringify({}) });
    await empty.arrayBuffer();
    assert.equal(empty.status, 400);
  } finally {
    await worker.dispose();
  }
});

test("pages render a native phone disclosure with navigation immediately after its summary", async () => {
  const worker = await startBuiltWorker();
  try {
    for (const path of ["/", "/meal-prep"]) {
      const html = await renderPage(worker, path);
      assert.match(html, /window\.__dpMenu/, `${path} includes optional early dismissal`);
      const disclosure = html.match(/<details class="dp-mobile-menu"[^>]*>([\s\S]*?)<\/details>/);
      assert.ok(disclosure, `${path} has native details navigation before hydration`);
      assert.match(disclosure[1], /<summary class="dp-menu-toggle"[^>]*aria-controls="dp-mobile-navigation"[^>]*>.*?Menu.*?<\/summary><nav id="dp-mobile-navigation"/s);
      assert.match(disclosure[1], /href="\/meal-prep"/);
      assert.match(disclosure[1], /href="\/faq"/);
      assert.match(html, /<nav class="dp-nav dp-nav-desktop"[^>]*>[\s\S]*?href="\/faq"/);
      assert.doesNotMatch(html, /window\.__dpMenu\.hydrated/, "no competing hydration toggle");
    }
  } finally {
    await worker.dispose();
  }
});

test("release build keeps public application intake closed and mock posting unavailable", async()=>{
 const worker=await startBuiltWorker();
 try{
  const home=await renderPage(worker,"/");
  assert.doesNotMatch(home,/<a[^>]*href="\/join-the-team"/);
  const application=await renderPage(worker,"/join-the-team");
  assert.match(application,/Online chef applications are not open/);
  assert.doesNotMatch(application,/<form[^>]*action="\/api\/chef-applications"/);
  const r=await worker.fetch("/api/chef-applications",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({fullName:"Fictional test only"})});
  assert.equal(r.status,503);await r.arrayBuffer();
  // Mock POST is tested directly with the built release gate and an owner/session
  // sentinel; Wrangler may restart on cold dynamic POSTs and does not replay them.

 }finally{await worker.dispose();}
});
