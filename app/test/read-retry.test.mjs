import {test} from "node:test";
import assert from "node:assert/strict";
import {retryRead} from "../lib/readRetry.ts";
const noWait=async () => {};
test("transient GET timeout retries once and recovers", async () => {
 let calls=0;
 const data = await retryRead(async () => {if (++calls===1) throw {code:"TIMEOUT"}; return {items:[1]};},noWait);
 assert.equal(calls,2); assert.deepEqual(data,{items:[1]});
});
test("server errors retry only once", async () => {
 let calls=0;
 await assert.rejects(()=>retryRead(async()=>{calls++;throw {status:503};},noWait),{status:503});
 assert.equal(calls,2);
});
test("not found and rate limited responses never retry",async()=>{
 for(const status of [400,401,403,404,429]){
 let calls=0;
 await assert.rejects(()=>retryRead(async()=>{calls++;throw {status};},noWait),{status});
 assert.equal(calls,1);
 }
});
