import assert from "node:assert/strict";
import test from "node:test";
import {needsPrivateScope,pendingVisitTown,pendingVisitScope,pendingVisitWork} from "../app/chef-pending-scope.ts";
const proposed={id:1,updatedAt:"2026-12-25T12:00:00Z",serviceDate:"2026-12-30",startTime:"14:00",endTime:"17:00",status:"scheduled",chefResponse:"pending",serviceType:"meal_prep",guestCount:2,chef:"QA Chef",chefPayCents:12000,location:"12 Private Street, Astoria OR",household:"Private Name",contactName:"Private Name",customerEmail:"private@example.invalid",contactPhone:"5551239876",address:"12 Private Street",accessNotes:"Secret code",notes:"Private medical note",receiptKey:"Private receipt",priceCents:25000,packageName:"Private Name meal plan",dishes:["Roast chicken","Private Name special recipe"],createdBy:"Private owner"};
const secrets=["Private Name","private@example.invalid","5551239876","12 Private Street","Secret code","Private medical note","Private receipt","Private owner"];
test("pending location exposes only exact known town, never address or free text",()=>{
 for(const [input,wanted] of [["Astoria","Astoria"],[" warrenton, OR ","Warrenton"],["Seaside Oregon","Seaside"],["Cannon Beach","Cannon Beach"],["12 Private Street, Astoria OR","Location pending"],["Call Private Name in Astoria","Location pending"],["","Location pending"]])assert.equal(pendingVisitTown(input),wanted);
});
test("pending/declined/unknown scope fail closed; accepted records use prior path",()=>{
 for(const chefResponse of ["pending","declined","",null,undefined])assert.equal(needsPrivateScope({chefResponse}),true);
 assert.equal(needsPrivateScope({chefResponse:"accepted"}),false);
});
test("work and schedule scope never spread private fields or custom recipe names",()=>{
 for(const event of [proposed,{...proposed,requestId:23},{...proposed,chefResponse:"declined"}]){
  const scope=pendingVisitScope(event,["Roast chicken"]),work=pendingVisitWork(event,["Roast chicken"]);
  for(const result of [scope,work]){
   const serialized=JSON.stringify(result);for(const value of secrets)assert.ok(!serialized.includes(value),value);
   assert.equal(result.household,"Proposed visit");assert.equal(result.chefPayCents,12000);assert.equal(result.guestCount,2);
   assert.deepEqual(result.dishes,["Roast chicken","Custom menu item"]);assert.equal(result.packageName,"Weekly meal prep");
   assert.equal(result.updatedAt,proposed.updatedAt);assert.equal(result.chefResponse,event.chefResponse);
  }
  assert.deepEqual(work.dishDetails,[]);assert.deepEqual(work.pantry,[]);assert.equal(work.customer,null);assert.equal(work.addressHeld,true);
  assert.equal(work.visit.contactName,"");assert.equal(work.visit.phone,"");assert.equal(work.visit.mapUrl,"");
  assert.equal(work.visit.accessNotes,"");assert.equal(work.visit.kitchenNotes,"");
 }
});
