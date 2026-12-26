import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import ts from "typescript";
import * as auth from "../app/auth-core.ts";

function loadTs(path, deps={}) {
  const source=readFileSync(new URL(path,import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const mod={exports:{}};
  new Function("require","module","exports",js)((name)=>{if(!(name in deps))throw Error("Unexpected dependency "+name);return deps[name]},mod,mod.exports);
  return mod.exports;
}
const {parseStaffCommand}=loadTs("../app/api/staff/staff-input.ts",{"../../auth-core":auth});
const owner={email:"owner@example.invalid",fullName:"Owner QA",role:"admin",status:"active"};
const chef={email:"chef@example.invalid",fullName:"Chef QA",role:"chef",status:"invited"};
function databaseFixture() {
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE staff_profiles (
    email TEXT PRIMARY KEY, full_name TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '', job_title TEXT NOT NULL DEFAULT 'Chef', hire_date TEXT NOT NULL DEFAULT '',
    emergency_contact TEXT NOT NULL DEFAULT '', food_handler_expires TEXT NOT NULL DEFAULT '',
    food_manager_expires TEXT NOT NULL DEFAULT '', admin_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  `);
  sqlite.exec(readFileSync(new URL("../drizzle/0024_chef_applications.sql",import.meta.url),"utf8"));
  const db={prepare(sql){
    const stmt=sqlite.prepare(sql);
    const methods=(...args)=>({run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}}),first:async()=>stmt.get(...args)??null,all:async()=>({results:stmt.all(...args)})});
    return {...methods(),bind:methods};
  }};
  const staff=loadTs("../db/staff.ts",{"cloudflare:workers":{env:{DB:db,BOOTSTRAP_ADMIN_EMAIL:owner.email}}});
  return {sqlite,staff,close:()=>sqlite.close()};
}
test("server rejects missing action, malformed identity, implicit or invalid role/status, unversioned edits",()=>{
  const base={action:"create",...chef};
  assert.deepEqual(parseStaffCommand({...base,email:"  CHEF@example.invalid "}),{action:"create",input:chef});
  for(const bad of [
    {...base,action:undefined},{...base,email:"not-an-email"},{...base,email:7},{...base,role:undefined},
    {...base,role:"owner"},{...base,status:undefined},{...base,status:"approved"},
    {...base,action:"update"},{...base,action:"update",expectedUpdatedAt:"not-a-date"},
  ]) assert.ok("error" in parseStaffCommand(bad));
});
test("explicit create collision cannot overwrite or activate an existing invited account",async()=>{
  const {staff,close}=databaseFixture();
  try{
    assert.equal(await staff.bootstrapFirstAdmin("random@example.invalid","No"),null);
    assert.equal((await staff.bootstrapFirstAdmin(owner.email,owner.fullName)).role,"admin");
    const created=await staff.createStaff(owner.email,chef);
    assert.equal(created.staff.status,"invited");
    assert.equal(await staff.resolveStaff(chef.email,chef.fullName),null);
    assert.deepEqual(await staff.createStaff(owner.email,{...chef,status:"active",role:"admin"}),{error:"exists"});
    assert.equal((await staff.getStaff(chef.email)).status,"invited");
    assert.deepEqual(await staff.createStaff(chef.email,{...chef,email:"other@example.invalid"}),{error:"forbidden"});
  }finally{close()}
});
test("fresh owner update activates chef, stale edits are rejected and omitted fields survive",async()=>{
  const {staff,close}=databaseFixture();
  try{
    await staff.bootstrapFirstAdmin(owner.email,owner.fullName);
    const {staff:newChef}=await staff.createStaff(owner.email,{...chef,adminNotes:"private test note",phone:"5550100"});
    const result=await staff.updateStaff(owner.email,{...chef,status:"active"},newChef.updatedAt);
    assert.equal(result.staff.status,"active");
    assert.notEqual(result.staff.updatedAt,newChef.updatedAt);
    assert.equal(result.staff.adminNotes,"private test note");
    assert.equal(result.staff.phone,"5550100");
    assert.equal((await staff.resolveStaff(chef.email,chef.fullName)).role,"chef");
    assert.deepEqual(await staff.updateStaff(owner.email,{...chef,status:"suspended"},newChef.updatedAt),{error:"stale"});
    assert.deepEqual(await staff.updateStaff(chef.email,{...chef,status:"active",role:"admin"},result.staff.updatedAt),{error:"forbidden"});
    const suspend=await staff.updateStaff(owner.email,{...chef,status:"suspended"},result.staff.updatedAt);
    assert.equal(suspend.staff.status,"suspended");
    assert.equal(await staff.resolveStaff(chef.email,chef.fullName),null);
  }finally{close()}
});
test("atomic last-admin check prevents concurrent removal of both administrators",async()=>{
  const {staff,close}=databaseFixture();
  try{
    const first=await staff.bootstrapFirstAdmin(owner.email,owner.fullName);
    assert.deepEqual(await staff.updateStaff(owner.email,{...owner,status:"suspended"},first.updatedAt),{error:"last-admin"});
    assert.deepEqual(await staff.updateStaff(owner.email,{...owner,role:"chef"},first.updatedAt),{error:"last-admin"});
    const secondInput={email:"second@example.invalid",fullName:"Second QA",role:"admin",status:"active"};
    const second=(await staff.createStaff(owner.email,secondInput)).staff;
    const results=await Promise.all([
      staff.updateStaff(owner.email,{...owner,status:"suspended"},first.updatedAt),
      staff.updateStaff(secondInput.email,{...secondInput,role:"chef"},second.updatedAt),
    ]);
    assert.equal(results.filter(r=>r.staff).length,1);
    assert.equal((await staff.listStaff()).filter(row=>row.role==="admin"&&row.status==="active").length,1);
    const inactive=results[0].staff?owner:secondInput;
    assert.deepEqual(await staff.createStaff(inactive.email,{...chef,email:"unauthorized@example.invalid"}),{error:"forbidden"});
  }finally{close()}
});


test("applicant roster and activation require latest approved and complete owner-reviewed onboarding",async()=>{
  const {sqlite,staff,close}=databaseFixture();
  try{
    await staff.bootstrapFirstAdmin(owner.email,owner.fullName);
    const newer="2026-12-25T12:00:00.000Z",older="2026-12-24T12:00:00.000Z";
    sqlite.prepare("INSERT INTO chef_applications(email,status,created_at,full_name,town,experience,availability,updated_at) VALUES (?,?,?,'Fictional QA','Astoria','Test','Test','2026-12-25T12:00:00.000Z')").run(chef.email,"pending",older);
    assert.deepEqual(await staff.createStaff(owner.email,chef),{error:"applicant-review"});
    sqlite.prepare("UPDATE chef_applications SET status='approved',reviewed_by=?,reviewed_at=? WHERE email=?").run(owner.email,older,chef.email);
    assert.deepEqual(await staff.createStaff(owner.email,{...chef,status:"active"}),{error:"applicant-review"});
    assert.deepEqual(await staff.createStaff(owner.email,{...chef,role:"admin",status:"invited"}),{error:"applicant-review"});
    const invite=(await staff.createStaff(owner.email,chef)).staff;assert.equal(invite.status,"invited");
    assert.deepEqual(await staff.updateStaff(owner.email,{...chef,status:"active"},invite.updatedAt),{error:"applicant-review"});
    sqlite.prepare(`UPDATE chef_applications SET classification='employee',classification_reviewed_by=?,classification_reviewed_at=?,credentials_status='verified_externally',orientation_status='completed',tax_document_status='not_applicable_reviewed',tax_status_reviewed_by=?,tax_status_reviewed_at=? WHERE email=?`).run(owner.email,older,owner.email,older,chef.email);
    // Latest decision is controlling; an older approved and complete row is insufficient.
    sqlite.prepare("INSERT INTO chef_applications(email,status,created_at,full_name,town,experience,availability,updated_at) VALUES (?,?,?,'Fictional QA','Astoria','Test','Test','2026-12-25T12:00:00.000Z')").run(chef.email,"declined",newer);
    assert.deepEqual(await staff.updateStaff(owner.email,{...chef,status:"active"},invite.updatedAt),{error:"applicant-review"});
    sqlite.prepare(`UPDATE chef_applications SET status='approved',reviewed_by=?,reviewed_at=?,classification='contractor',classification_reviewed_by=?,classification_reviewed_at=?,credentials_status='verified_externally',orientation_status='completed',tax_document_status='verified_externally',tax_status_reviewed_by=?,tax_status_reviewed_at=? WHERE email=? AND created_at=?`).run(owner.email,newer,owner.email,newer,owner.email,newer,chef.email,newer);
    assert.deepEqual(await staff.updateStaff(owner.email,{...chef,status:"active",role:"admin"},invite.updatedAt),{error:"applicant-review"});
    const active=(await staff.updateStaff(owner.email,{...chef,status:"active"},invite.updatedAt)).staff;
    assert.equal(active.status,"active");assert.equal(active.role,"chef");
    sqlite.prepare("INSERT INTO chef_applications(email,status,created_at,full_name,town,experience,availability,updated_at) VALUES (?,?,?,'Fictional QA','Astoria','Test','Test','2026-12-25T12:00:00.000Z')").run(chef.email,"pending","2026-12-26T12:00:00.000Z");
    assert.equal((await staff.resolveStaff(chef.email,chef.fullName)).status,"active");
    assert.equal((await staff.updateStaff(owner.email,{...chef,status:"active",fullName:"Existing active chef"},active.updatedAt)).staff.fullName,"Existing active chef");
  }finally{close()}
});
