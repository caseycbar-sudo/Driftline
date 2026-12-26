import test from "node:test";
import assert from "node:assert/strict";
import {businessDate,expandedUtcRange,ledgerRange,paymentEvidence,visitEvidence,requestEvidence,timeEvidence,ledgerTotals,ledgerCsv,mockPayload,mockResult} from "../app/accounting-core.ts";
const paid={id:1,schedule_event_id:5,kind:"visit_charge",status:"paid",amount_cents:26234,service_cents:25000,grocery_cents:1234,environment:"sandbox",square_payment_id:"fake-payment",paid_at:"2026-12-26T02:30:00Z",created_at:"2026-12-25T00:00:00Z",event_service_type:"meal_prep",event_status:"completed",event_identity_match:1,event_price_cents:25000,event_grocery_cents:1234,provider_count:1};
const visit={id:5,status:"completed",service_date:"2026-12-25",price_cents:25000,grocery_cents:1234,chef_pay_cents:9000,completed_at:"2026-12-26T02:30:00Z",completion_identity_match:1,chef_response:"accepted",receipt_present:true};
test("Oregon business date accounts for midnight and DST; query padding and exact dates",()=>{
 assert.equal(businessDate("2026-12-26T07:59:59Z"),"2026-12-25");
 assert.equal(businessDate("2026-12-26T08:00:00Z"),"2026-12-26");
 assert.equal(businessDate("2026-07-01T06:59:59Z"),"2026-06-30");
 assert.equal(businessDate("2026-07-01T07:00:00Z"),"2026-07-01");
 assert.deepEqual(expandedUtcRange({from:"2026-12-25",to:"2026-12-25"}),{from:"2026-12-24",to:"2026-12-26"});
 assert.equal(ledgerRange("2026-02-30","2026-03-01"),null);
 assert.equal(ledgerRange("2025-01-01","2026-02-01"),null);
});
test("recorded cash and delivered service remain separate, with immutable evidence identifiers",()=>{
 const p=paymentEvidence(paid),v=visitEvidence(visit),rows=[p,...v];
 assert.equal(p.date,"2026-12-25");assert.equal(p.evidenceTimestamp,paid.paid_at);assert.equal(p.sourceId,"payment:1:receipt");
 assert.equal(p.kind,"cash_receipt");assert.equal(p.serviceCents,25000);assert.equal(p.groceryCents,1234);
 assert.deepEqual(v.map(x=>x.sourceId),["visit:5:service","visit:5:groceries","visit:5:chef-pay"]);
 const totals=ledgerTotals(rows);
 assert.equal(totals.sandboxCashCents,26234);assert.equal(totals.serviceDeliveryCandidateCents,25000);assert.equal(totals.groceryReceiptCents,1234);assert.equal(totals.chefPayCandidateCents,9000);assert.equal(totals.productionCashCents,0);
});
test("unknown, unpaid, duplicate, ambiguous legacy, and amount mismatch are review only",()=>{
 for(const change of [{status:"unknown"},{status:"link_sent"},{provider_count:2},{square_payment_id:""},{environment:""},{amount_cents:123},{event_identity_match:0},{paid_at:"bad"}]){
  const p=paymentEvidence({...paid,...change});assert.equal(p.kind,"payment_review");assert.equal(mockPayload(p),null);assert.equal(ledgerTotals([p]).sandboxCashCents,0);
 }
});
test("standalone deposit is recorded receipt only and not allocated to service",()=>{
 const p=paymentEvidence({...paid,kind:"pay_link",schedule_event_id:0,event_service_type:""});assert.equal(p.kind,"cash_receipt");assert.equal(p.serviceCents,null);assert.equal(p.groceryCents,null);assert.equal(ledgerTotals([p]).serviceDeliveryCandidateCents,0);
 const prod=paymentEvidence({...paid,environment:"production"});assert.equal(mockPayload(prod),null);assert.equal(ledgerTotals([prod]).productionCashCents,26234);
});
test("completion and receipt evidence gate service/groceries/recorded flat pay candidates; no invented costs",()=>{
 const noReceipt=visitEvidence({...visit,receipt_present:false});assert.equal(noReceipt[1].kind,"visit_review");assert.equal(ledgerTotals(noReceipt).groceryReceiptCents,0);
 for(const change of [{status:"canceled"},{completed_at:""},{completion_identity_match:0},{chef_response:"pending"}]){
  const rows=visitEvidence({...visit,...change});assert.equal(rows.every(r=>!r.mockEligible),true);assert.equal(ledgerTotals(rows).chefPayCandidateCents,0);assert.equal(ledgerTotals(rows).serviceDeliveryCandidateCents,0);
 }
 const t=timeEvidence({id:8,started_at:"2026-12-26T02:00:00Z",ended_at:"2026-12-26T05:00:00Z",mileage_hundredths:1234});
 assert.equal(t.date,"2026-12-25");assert.equal(t.minutes,180);assert.equal(t.amountCents,null);assert.equal(t.mockEligible,false);
 const q=requestEvidence({id:9,price_cents:90000,status:"requested",created_at:"2026-12-26T02:00:00Z"});assert.equal(q.kind,"proposal");assert.equal(ledgerTotals([q]).serviceDeliveryCandidateCents,0);
});
test("CSV escaping prevents spreadsheet formulas; payload allowlists fields; exact reconciliation rejects mismatch",()=>{
 const row=paymentEvidence({...paid,square_payment_id:"=cmd(1)"});
 assert.match(ledgerCsv([row]),/"'=cmd\(1\)"/);
 assert.ok(!mockPayload({...row,customerEmail:"private@example.invalid",cardId:"sensitive",description:"private"}).includes("private"));
 const original=mockPayload(row);assert.equal(mockPayload(row),original);assert.notEqual(mockPayload({...row,amountCents:row.amountCents+1}),original);
 assert.equal(mockResult(original,original),"mock_verified");assert.equal(mockResult(original,original+"x"),"mismatch");assert.equal(mockResult(original,null),"mismatch");
});
