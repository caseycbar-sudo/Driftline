import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import ts from "typescript";
import { DatabaseSync } from "node:sqlite";
import { approvalInsideWindow, validOregonInterval, parseApproval, earliestDate } from "../app/request-core.ts";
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


const chef="chef@example.invalid", other="other@example.invalid", customer="customer@example.invalid", owner="owner@example.invalid";
const date="2027-01-20", next="2027-01-27", later="2027-02-03";
function fixture(){
  const sqlite=new DatabaseSync(":memory:");
  for(const file of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())sqlite.exec(readFileSync("drizzle/"+file,"utf8"));
  for(const email of [chef,other])sqlite.prepare("INSERT INTO staff_profiles(email,full_name,role,status,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(email,"Chef","chef","active","2026-01-01","2026-01-01");
  const db={prepare(sql){return{bind(...args){const q=sqlite.prepare(sql);return{async first(){return q.get(...args)??null},async all(){return {results:q.all(...args)}},async run(){const r=q.run(...args);return{meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}}}}}},async batch(stmts){sqlite.exec("BEGIN IMMEDIATE");try{const out=[];for(const s of stmts)out.push(await s.run());sqlite.exec("COMMIT");return out}catch(e){sqlite.exec("ROLLBACK");throw e}}};
  const mocks={"cloudflare:workers":{env:{DB:db}}},cache=new Map(),schedule=loadModule("db/schedule.ts",mocks,cache),requests=loadModule("db/requests.ts",mocks,cache);
  const input={...schedule.VISIT_DEFAULTS,serviceDate:date,startTime:"09:00",endTime:"12:00",household:"Synthetic",chef:"Chef",chefEmail:chef,customerEmail:customer,dishes:["A","B"],packageName:"2 meals for 2",priceCents:20000};
  const request=(patch={})=>requests.createRequest(customer,{recipeIds:[1,2],dishes:input.dishes,people:2,packageName:input.packageName,priceCents:20000,address:"Synthetic",city:"Astoria",windows:[{date,from:"09:00",to:"12:00"}],accessNotes:"Synthetic",kitchenNotes:"Synthetic",...patch});
  return {sqlite,schedule,requests,input,request,mocks,cache};
}
test("atomic recurring insert rejects whole series if one date is blocked or overlaps",async()=>{
  const {sqlite,schedule,input}=fixture();
  sqlite.prepare("INSERT INTO blocked_dates(date,note,created_by,created_at) VALUES (?,?,?,?)").run(next,"test",owner,"2026-12-25");
  assert.equal(await schedule.createEventSeries(owner,input,[date,next,later],"test"),null);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM schedule_events").get().n,0);
  sqlite.prepare("DELETE FROM blocked_dates WHERE date=?").run(next);
  const first=await schedule.createEvent(owner,{...input,serviceDate:next});
  assert.ok(first);
  assert.equal(await schedule.createEventSeries(owner,input,[date,next,later],"test"),null);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM schedule_events").get().n,1);
  const ok=await schedule.createEventSeries(owner,{...input,startTime:"12:00",endTime:"15:00"},[date,next,later],"test2");
  assert.equal(ok.length,3,"adjacent intervals do not overlap");
  assert.equal(await schedule.patchEvent(ok[0].id,{serviceDate:next,startTime:"11:00",endTime:"14:00"},ok[0].updatedAt),null);
  assert.equal(await schedule.createEvent(owner,{...input,chefEmail:"missing@example.invalid"}),null);
  sqlite.close();
});
test("linked pending chef cannot work; acceptance and reassign/decline are version-bound",async()=>{
  const {sqlite,schedule,requests,input,request}=fixture();const r=await request();
  const v=await schedule.approveRequestVisit(r,owner,input,null,false,"");assert.ok(v);
  assert.equal((await requests.getRequest(r.id)).status,"awaiting_chef");
  assert.equal(await schedule.toggleVisitWork(v,chef,"job","job"),null);
  assert.equal(await schedule.setChefEventStatus(v.id,chef,"shopping",["scheduled"]),false);
  assert.equal(await schedule.acceptRequestVisit(v,await requests.getRequest(r.id)),true);
  const accepted=await schedule.getEvent(v.id),linked=await requests.getRequest(r.id);
  assert.equal(linked.status,"scheduled");
  const changed=await schedule.changeChefAssignment(accepted,linked,{name:"Other",email:other});assert.equal(changed.chefResponse,"pending");
  assert.equal((await requests.getRequest(r.id)).status,"awaiting_chef");
  assert.equal(await schedule.changeChefAssignment(accepted,linked,null),null,"stale old chef release must fail");
  assert.equal(await schedule.acceptRequestVisit(v,await requests.getRequest(r.id)),false);
  assert.equal(await schedule.acceptRequestVisit(changed,await requests.getRequest(r.id)),true);
  const nextVisit=await schedule.getEvent(v.id),nextReq=await requests.getRequest(r.id);
  const released=await schedule.changeChefAssignment(nextVisit,nextReq,null);assert.equal(released.chefEmail,"");assert.equal(released.chefResponse,"declined");
  assert.equal((await requests.getRequest(r.id)).status,"awaiting_chef");
  assert.equal(await schedule.deleteEvent(v.id),"has-history");
  sqlite.close();
});
test("overlap guarded at actual approval; stale cancellation cannot remove replaced assignment",async()=>{
  const {sqlite,schedule,requests,input,request}=fixture();const r=await request(),v=await schedule.approveRequestVisit(r,owner,input,null,false,"");assert.ok(v);
  const r2=await request({kitchenNotes:"Different legitimate request"});assert.equal(await schedule.approveRequestVisit(r2,owner,input,null,false,""),null);
  const rNow=await requests.getRequest(r.id),reassigned=await schedule.changeChefAssignment(v,rNow,{name:"Other",email:other});assert.ok(reassigned);
  assert.equal(await requests.patchRequest(r.id,{status:"cancelled"},rNow.updatedAt,v.id,v.updatedAt),null);
  const fresh=await requests.getRequest(r.id);assert.ok(await requests.patchRequest(r.id,{status:"cancelled"},fresh.updatedAt,v.id,reassigned.updatedAt));
  assert.equal((await schedule.getEvent(v.id)).status,"cancelled");
  assert.ok(await schedule.approveRequestVisit(r2,owner,input,null,false,""));
  sqlite.close();
});
test("accepted event timer and status are atomic and stale taps create no extra time entries",async()=>{
  const {sqlite,schedule,requests,input,request}=fixture();const r=await request(),v=await schedule.approveRequestVisit(r,owner,input,null,false,"");assert.ok(await schedule.acceptRequestVisit(v,await requests.getRequest(r.id)));
  const a=await schedule.getEvent(v.id);assert.ok((await schedule.toggleVisitWork(a,chef,"shopping","shopping")).active);
  assert.equal(await schedule.toggleVisitWork(a,chef,"shopping","shopping"),null);
  const buying=await schedule.getEvent(v.id);assert.equal(await schedule.toggleVisitWork(buying,chef,"job","job"),null);
  assert.equal((await schedule.toggleVisitWork(buying,chef,"shopping","shopping")).active,false);
  const bought=await schedule.getEvent(v.id);assert.ok((await schedule.toggleVisitWork(bought,chef,"job","job")).active);
  assert.equal(await schedule.toggleVisitWork(bought,chef,"job","job"),null);
  assert.equal((await schedule.getEvent(v.id)).status,"in-progress");
  assert.equal(sqlite.prepare("SELECT count(*) n FROM chef_time_entries").get().n,2);
  sqlite.close();
});
test("Oregon window checks reject past/outside/overnight and DST gap/fold",()=>{
  assert.equal(parseApproval({date,startTime:"22:30",minutes:180,chefEmail:chef}).ok,false);
  assert.equal(validOregonInterval("2027-03-14","01:00","04:00"),false);
  assert.equal(validOregonInterval("2027-11-07","01:00","04:00"),false);
  assert.equal(validOregonInterval("2027-03-14","08:00","11:00"),true);
  const windows=[{date,from:"09:00",to:"12:00"}];
  assert.equal(approvalInsideWindow(windows,date,"08:00","11:00",Date.parse("2026-12-25")),false);
  assert.equal(approvalInsideWindow(windows,date,"09:00","12:00",Date.parse("2027-02-01")),false);
  assert.equal(approvalInsideWindow(windows,date,"09:00","12:00",Date.parse("2026-12-25")),true);
});

test("standalone deletion refuses stale calendar version but preserves legacy no-version compatibility",async()=>{
  const {sqlite,schedule,input}=fixture();const original=await schedule.createEvent(owner,input);
  assert.ok(original);
  const edited=await schedule.patchEvent(original.id,{notes:"new owner notes"},original.updatedAt);
  assert.ok(edited);assert.notEqual(edited.updatedAt,original.updatedAt);
  assert.equal(await schedule.deleteEvent(original.id,original.updatedAt),"stale");
  assert.equal((await schedule.getEvent(original.id)).notes,"new owner notes");
  assert.equal(await schedule.deleteEvent(original.id,edited.updatedAt),"deleted");
  const other=await schedule.createEvent(owner,input);assert.ok(other);
  assert.equal(await schedule.deleteEvent(other.id),"deleted");
  sqlite.close();
});

test("immediate identical pending retries reuse one row, while distinct or old/closed requests persist",async()=>{
  const {sqlite,requests,input,request}=fixture();
  const a=await request(),b=await request();
  assert.equal(a.newlyCreated,true);assert.equal(b.newlyCreated,false);assert.equal(a.id,b.id);
  const distinct={kitchenNotes:"different request"};
  const [c,d]=await Promise.all([request(distinct),request(distinct)]);
  assert.equal(c.id,d.id);assert.equal([c.newlyCreated,d.newlyCreated].filter(Boolean).length,1);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM session_requests").get().n,2);
  const otherWindow=await request({windows:[{date,from:"13:00",to:"17:00"}]});assert.ok(otherWindow.newlyCreated);
  const otherAddress=await request({address:"Distinct address"});assert.ok(otherAddress.newlyCreated);
  sqlite.prepare("UPDATE session_requests SET created_at=? WHERE id=?").run(new Date(Date.now()-121000).toISOString(),a.id);
  const aged=await request();assert.ok(aged.newlyCreated);assert.notEqual(aged.id,a.id);
  sqlite.prepare("UPDATE session_requests SET status='cancelled' WHERE id=?").run(aged.id);
  const closed=await request();assert.ok(closed.newlyCreated);assert.notEqual(closed.id,aged.id);
  const recent=await requests.findRecentRequest(customer,{recipeIds:[1,2],dishes:input.dishes,people:2,packageName:input.packageName,priceCents:20000,address:"Synthetic",city:"Astoria",windows:[{date,from:"09:00",to:"12:00"}],accessNotes:"Synthetic",kitchenNotes:"Synthetic"});
  assert.equal(recent.id,closed.id);
  sqlite.close();
});

test("real request POST retries return same ID and send one notification, including when availability changed",async()=>{
  const {sqlite,mocks,cache}=fixture();let notifications=0;let unavailable=[];
  Object.assign(mocks,{
    "app/auth.ts":{getUser:async()=>({email:customer,displayName:"QA"})},
    "db/customers.ts":{getOrCreateCustomer:async()=>({fullName:"QA",phone:"5035550101",streetAddress:"Synthetic",city:"Astoria",householdSize:2,dietaryNeeds:"",noAllergies:true,accessNotes:"",kitchenNotes:""})},
    "db/pricing.ts":{getPricing:async()=>DEFAULT_PRICING},
    "db/cookbook.ts":{getCookbook:async()=>[{id:1,title:"A",category:"Poultry",side:"meal-prep"},{id:2,title:"B",category:"Poultry",side:"meal-prep"}]},
    "app/square.ts":{squareConfig:()=>null},
    "db/private-chef.ts":{},
    "app/notify.ts":{},
    "db/availability.ts":{unavailableBetween:async()=>unavailable},
    "app/request-emails.ts":{notifyRequestSubmitted:async()=>{notifications++}},
    "db/messages.ts":{},
    "app/billing.ts":{},
  });
  const route=loadModule("app/api/requests/route.ts",mocks,cache),day=earliestDate(Date.now()+8*86400000);
  const input={recipeIds:[1,2],people:2,quotedServiceCents:20000,acceptedQuote:true,acceptedPolicy:true,city:"Astoria",windows:[{date:day,from:"09:00",to:"13:00"}]};
  const req=fields=>new Request("http://localhost/api/requests",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(fields)});
  const responses=await Promise.all([route.POST(req(input)),route.POST(req(input))]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
  const rows=await Promise.all(responses.map(r=>r.json()));assert.equal(rows[0].id,rows[1].id);assert.equal(notifications,1);
  unavailable=[day];
  const replay=await route.POST(req(input));assert.equal(replay.status,200);assert.equal((await replay.json()).id,rows[0].id);assert.equal(notifications,1);
  const blocked=await route.POST(req({...input,kitchenNotes:"A distinct request"}));assert.equal(blocked.status,400);assert.equal(notifications,1);
  unavailable=[];const distinct=await route.POST(req({...input,kitchenNotes:"A distinct request"}));assert.equal(distinct.status,201);assert.equal(notifications,2);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM session_requests").get().n,2);
  sqlite.close();
});
