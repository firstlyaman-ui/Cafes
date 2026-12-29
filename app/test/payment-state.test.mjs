import { strict as assert } from "node:assert";
import { test } from "node:test";
import { paymentConfirmed, paymentSummary } from "../lib/paymentState.ts";
import { daySummary, parseCash } from "../lib/kitchen.ts";
const base={id:"test",status:"new",createdAt:Date.now(),items:[],total:100};
test("table tickets not paid until confirmed paid", ()=>{
 for(const status of ["new","preparing","ready","cancelled"]){
  assert.equal(paymentConfirmed({...base,status,tabId:"TB",paidAt:0}),false);
 }
 assert.equal(paymentConfirmed({...base,status:"paid",tabId:"TB",paidAt:Date.now()}),true);
 assert.match(paymentSummary({...base,status:"ready",tabId:"TB"}),/Unpaid/);
 assert.match(paymentSummary({...base,status:"cancelled"}),/no further payment due/);
 assert.equal(paymentConfirmed({...base,status:"preparing"}),true);
});
test("sales tally uses payment time, not kitchen phase", ()=>{
 const now=Date.now(), paidAt=now-10;
 const paid={...base,status:"paid",tabId:"TB",paidAt,createdAt:now-86400000};
 const open={...base,status:"ready",tabId:"TB",paidAt:0};
 const cancelled={...base,status:"cancelled",paidAt};
 assert.equal(daySummary([paid,open,cancelled],now).revenue,100);
 assert.equal(parseCash("-500"),0); assert.equal(parseCash("500.5.4"),0);
 assert.equal(parseCash("₹ 1,000.50"),1000.5);
});
