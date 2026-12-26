import assert from "node:assert/strict";
import test from "node:test";
import { addCalendarDays,calendarDateLabel,canWorkVisit,currentShoppingProgress,labelMaxDays,labelUseBy,shoppingNeeds,shoppingSignature,validPreparedDate } from "../app/portal/chef-workflow.ts";
const dish={title:"Chicken",portions:2,ingredients:["1 lb chicken"]};
const item={key:"oz:chicken",name:"chicken",quantity:1,unit:"lb",display:"1 lb chicken",category:"Meat & seafood",dishes:["Chicken"],onHand:false};
test("shopping progress invalidates when quantities, visit date, ingredients or pantry change",()=>{
 const first=shoppingSignature("2026-12-25",[dish],[item]);
 const saved={signature:first,checked:{[item.key]:true},missingPantry:{}};
 assert.equal(currentShoppingProgress(saved,first).checked[item.key],true);
 for(const next of [
   shoppingSignature("2026-12-26",[dish],[item]),
   shoppingSignature("2026-12-25",[{...dish,portions:3}],[{...item,quantity:1.5}]),
   shoppingSignature("2026-12-25",[{...dish,ingredients:["1 lb turkey"]}],[item]),
   shoppingSignature("2026-12-25",[dish],[{...item,onHand:true}]),
 ]) assert.deepEqual(currentShoppingProgress(saved,next).checked,{});
});
test("known pantry excludes purchase unless chef marks missing",()=>{
 const pantry={...item,onHand:true};
 assert.equal(shoppingNeeds([pantry],{})[0].onHand,true);
 assert.equal(shoppingNeeds([pantry],{[pantry.key]:true})[0].onHand,false);
 assert.equal(shoppingNeeds([item],{})[0].onHand,false);
});
test("work controls require accepted active assignment",()=>{
 for(const status of ["scheduled","confirmed","shopping","in-progress"])assert.equal(canWorkVisit({chefResponse:"accepted",status}),true);
 for(const chefResponse of ["pending","declined",undefined])assert.equal(canWorkVisit({chefResponse,status:"scheduled"}),false);
 for(const status of ["completed","cancelled"])assert.equal(canWorkVisit({chefResponse:"accepted",status}),false);
});
test("civil dates survive DST, year rollover, and time-zone independent display",()=>{
 assert.equal(addCalendarDays("2026-12-31",2),"2027-01-02");
 assert.equal(addCalendarDays("2026-03-07",4),"2026-03-11");
 assert.equal(addCalendarDays("2026-10-31",4),"2026-11-04");
 assert.equal(validPreparedDate("2026-02-30"),false);
 assert.equal(validPreparedDate(""),false);
 assert.equal(calendarDateLabel("2026-12-25"),"Dec 25, 2026");
});
test("seafood and unchecked dishes get conservative use-by and no extended refrigerated date",()=>{
 const fish={title:"Salmon",allergens:["Fish"],allergensKnown:true};
 const other={title:"Chicken",allergens:[],allergensKnown:true};
 const unknown={title:"Customer recipe",allergens:[],allergensKnown:false};
 assert.equal(labelMaxDays(fish),2);
 assert.equal(labelUseBy("2026-12-25",fish,7),"2026-12-27");
 assert.equal(labelUseBy("2026-12-25",other),"2026-12-29");
 assert.equal(labelUseBy("2026-12-25",unknown),"2026-12-27");
 assert.equal(labelUseBy("2026-12-25",other,1),"2026-12-26");
});
