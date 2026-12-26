import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import ts from "typescript";
import { DatabaseSync } from "node:sqlite";
import { parseChefApplication, parseChefReview, reviewProblem } from "../app/chef-application-core.ts";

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



const applicant={fullName:"Fictional Cook",email:"fake-cook@example.invalid",phone:"503-555-0104",town:"Astoria",experience:"Several years cooking in professional kitchens.",availability:"Weekdays in the morning.",consentToContact:true};
const owner="fake-owner@example.invalid";
function fixture(applicationsOpen=true){
 const sqlite=new DatabaseSync(":memory:");
 for(const file of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())sqlite.exec(readFileSync("drizzle/"+file,"utf8"));
 sqlite.prepare("INSERT INTO staff_profiles(email,full_name,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(owner,"Fictional Owner","admin","active","2026-01-01","2026-01-01");
 const db={prepare(sql){
   return {bind(...args){
     const q=sqlite.prepare(sql);
     return {
       async first(){return q.get(...args)??null},
       async all(){return {results:q.all(...args)}},
       async run(){const r=q.run(...args);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}
     };
   }};
 }};

 let role="guest";const mocks={"cloudflare:workers":{env:{DB:db}},"app/release-gates.ts":{PUBLIC_CHEF_APPLICATIONS_OPEN:applicationsOpen},"app/staff-auth.ts":{requireStaffRole:async requested=>role===requested?{email:owner,staff:{role}}:null}},cache=new Map();
 return {sqlite,mocks,cache,agency:loadModule("db/chef-applications.ts",mocks,cache),publicAPI:loadModule("app/api/chef-applications/route.ts",mocks,cache),admin:loadModule("app/api/admin/chef-applications/route.ts",mocks,cache),setRole:r=>{role=r}};
}
const req=(data,method="POST",origin="http://localhost")=>new Request("http://localhost/api/chef-applications",{method,headers:{"content-type":"application/json",origin},body:JSON.stringify(data)});
test("minimal applicant validation excludes tax IDs, uploads, markup, URLs, and unknown fields",()=>{
 const good=parseChefApplication({...applicant,email:"  FAKE-COOK@example.invalid  "});assert.ok(good.ok);assert.equal(good.application.email,applicant.email);
 for(const patch of [{experience:"Tax identifier 123-45-6789"},{availability:"Tax ID 12-3456789"},{town:"123456789"},{experience:"https://example.invalid/tax.pdf"},{experience:"<script>alert(1)</script>"},{SSN:"123456789"},{file:"document"},{phone:"123-45-6789"},{email:"<fake>@example.invalid"},{consentToContact:false},{experience:"x".repeat(901)}]){
   assert.equal(parseChefApplication({...applicant,...patch}).ok,false,JSON.stringify(Object.keys(patch)));
 }
});
test("actual public handler saves one exact application, returns no ID/status, rejects forged fields, and applies per-email cap",async()=>{
 const f=fixture();
 const a=await f.publicAPI.POST(req(applicant)),b=await f.publicAPI.POST(req(applicant));
 assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(await a.json(),await b.json());
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM chef_applications").get().n,1);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM staff_profiles").get().n,1);
 assert.equal((await f.publicAPI.POST(req({...applicant,experience:"TIN 123-45-6789"}))).status,400);
 assert.equal((await f.publicAPI.POST(req(applicant,"POST","https://different.example.invalid"))).status,403);
 for(let i=0;i<4;i++)assert.equal((await f.publicAPI.POST(req({...applicant,availability:"Distinct availability "+i}))).status,200);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM chef_applications").get().n,5);
 assert.equal((await f.publicAPI.POST(req({...applicant,availability:"Distinct availability capped"}))).status,429);
 assert.equal((await f.publicAPI.POST(req(applicant))).status,200,"exact retry at cap");
 assert.equal((await f.publicAPI.POST(req({...applicant,email:"other-cook@example.invalid"}))).status,200,"other email unaffected");
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM chef_applications").get().n,6);
 f.sqlite.close();
});
test("owner-only review requires explicit classification/tax/decision checks; no account/assignment created",async()=>{
 const f=fixture();await f.publicAPI.POST(req(applicant));
 for(const role of ["guest","customer","chef"]){f.setRole(role);assert.equal((await f.admin.GET()).status,403);assert.equal((await f.admin.PATCH(req({id:1},"PATCH"))).status,403)}
 f.setRole("admin");const list=await f.admin.GET();assert.equal(list.status,200);assert.equal(list.headers.get("cache-control"),"private, no-store");
 const item=(await list.json()).applications[0];assert.equal(item.status,"pending");assert.equal(item.classification,"unreviewed");
 const review={id:item.id,expectedUpdatedAt:item.updatedAt,status:"approved",classification:"contractor",taxDocumentStatus:"verified_externally",credentialsStatus:"verified_externally",orientationStatus:"completed"};
 assert.equal((await f.admin.PATCH(req(review,"PATCH"))).status,400);
 assert.equal((await f.admin.PATCH(req({...review,confirmDecision:true,confirmClassification:true},"PATCH"))).status,400);
 assert.equal((await f.admin.PATCH(req({...review,confirmDecision:true,confirmClassification:true,confirmTaxStatus:true,taxId:"123456789"},"PATCH"))).status,400);
 const accepted=await f.admin.PATCH(req({...review,confirmDecision:true,confirmClassification:true,confirmTaxStatus:true},"PATCH"));
 assert.equal(accepted.status,200);const updated=(await accepted.json()).application;assert.equal(updated.status,"approved");assert.equal(updated.classification,"contractor");assert.equal(updated.classificationReviewedBy,owner);assert.ok(updated.taxStatusReviewedAt);assert.ok(updated.reviewedAt);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM staff_profiles").get().n,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM schedule_events").get().n,0);
 assert.equal((await f.admin.PATCH(req({...review,confirmDecision:true,confirmClassification:true,confirmTaxStatus:true},"PATCH"))).status,409);
 f.sqlite.prepare("UPDATE staff_profiles SET status='suspended' WHERE email=?").run(owner);
 assert.equal((await f.admin.PATCH(req({...review,expectedUpdatedAt:updated.updatedAt,confirmDecision:true,confirmClassification:true,confirmTaxStatus:true},"PATCH"))).status,403,"revoked owner CAS");
 f.sqlite.close();
});
test("classification and tax status are separate owner-confirmed checklist decisions",()=>{
 const current={status:"pending",classification:"unreviewed",taxDocumentStatus:"not_reviewed",credentialsStatus:"not_reviewed",orientationStatus:"not_started"};
 const payload={...current,expectedUpdatedAt:new Date().toISOString(),classification:"employee",confirmClassification:false};
 const parsed=parseChefReview(payload);assert.ok(parsed.ok);assert.match(reviewProblem(current,parsed.review),/classification/);
 const yes=parseChefReview({...payload,confirmClassification:true});assert.ok(yes.ok);assert.equal(reviewProblem(current,yes.review),null);
});

test("native pre-hydration form submission is POST-safe and never redirects PII",async()=>{
 const f=fixture(),source=readFileSync("app/join-the-team/ApplicationForm.tsx","utf8");
 assert.match(source,/method="post" action="\/api\/chef-applications"/i);
 const params=new URLSearchParams({...applicant,consentToContact:"yes"});
 const native=new Request("http://localhost/api/chef-applications",{method:"POST",headers:{origin:"http://localhost","content-type":"application/x-www-form-urlencoded"},body:params.toString()});
 const response=await f.publicAPI.POST(native);assert.equal(response.status,200);assert.equal(response.headers.get("location"),null);assert.match(response.headers.get("content-type"),/text\/html/);
 const html=await response.text();assert.match(html,/Application received/);assert.ok(!html.includes(applicant.email)&&!html.includes(applicant.fullName));
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM chef_applications").get().n,1);
 f.sqlite.close();
});

test("closed release intake rejects JSON and native submissions without saving applicant data", async()=>{
 const f=fixture(false);
 const json=await f.publicAPI.POST(req(applicant));assert.equal(json.status,503);assert.match(json.headers.get("cache-control")??"",/no-store/);
 const native=await f.publicAPI.POST(new Request("http://localhost/api/chef-applications",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({...applicant,consentToContact:"yes"}).toString()}));
 assert.equal(native.status,503);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM chef_applications").get().n,0);
 f.sqlite.close();
});

test("release mock gate rejects even enabled sandbox loopback before session or storage lookup",async()=>{
 const mocks={"cloudflare:workers":{env:{ACCOUNTING_LOCAL_MOCK:"1",SQUARE_ENVIRONMENT:"sandbox"}},
  "app/staff-auth.ts":{requireStaffRole:async()=>{throw new Error("Mock should be blocked before auth.");}}};
 const cache=new Map(),accounting=loadModule("db/accounting.ts",mocks,cache);
 assert.equal(accounting.localAccountingMockEnabled("http://127.0.0.1:1234/api/admin/accounting"),false);
 const route=loadModule("app/api/admin/accounting/route.ts",mocks,cache);
 const r=await route.POST(new Request("http://127.0.0.1:1234/api/admin/accounting",{method:"POST",headers:{"content-type":"application/json"},body:"{}"}));
 assert.equal(r.status,403);assert.match((await r.json()).error,/disabled/);
});
