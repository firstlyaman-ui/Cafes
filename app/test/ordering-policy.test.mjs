import { test } from "node:test";
import assert from "node:assert/strict";
import { lastCallExpired, LAST_CALL_HOLD_MS } from "../lib/orderingPolicy.ts";
const now = 1798542494572;
test("last call only pauses ordering during the ten-hour hold", () => {
  assert.equal(lastCallExpired({lastCallEnabled:true,lastCallEndsAt:1788753592249},now),false);
  assert.equal(lastCallExpired({lastCallEnabled:true,lastCallEndsAt:now+1000},now),false);
  assert.equal(lastCallExpired({lastCallEnabled:true,lastCallEndsAt:now},now),true);
  assert.equal(lastCallExpired({lastCallEnabled:true,lastCallEndsAt:now-LAST_CALL_HOLD_MS+1},now),true);
  assert.equal(lastCallExpired({lastCallEnabled:true,lastCallEndsAt:now-LAST_CALL_HOLD_MS},now),false);
  assert.equal(lastCallExpired({lastCallEnabled:false,lastCallEndsAt:now},now),false);
  assert.equal(lastCallExpired({lastCallEnabled:true,lastCallEndsAt:null},now),false);
});
