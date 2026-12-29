const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers/server");
let srv;
before(async () => { srv=await startServer(); });
after(async () => srv && srv.close());
const slug="velvet-bean";
const body={table:"04", guestName:"Synthetic guest", notes:"Synthetic private note", phone:"9000000001",items:[{itemId:"vb-flat-white",qty:1}]};
test("Shared bill exposes explicit safe projection; own order and staff retain authorized details", async()=>{
 const created=await srv.call("POST",`/cafes/${slug}/orders`,{body});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const o=created.data;
 const res=await fetch(`${srv.base}/cafes/${slug}/tabs/${o.tabId}?code=${o.tabCode}`);
 assert.equal(res.status,200);
 assert.match(res.headers.get("cache-control"),/no-store/);
 assert.equal(res.headers.get("referrer-policy"),"no-referrer");
 const data=await res.json();
 assert.equal(data.orders[0].guestName,"Guest");
 for(const key of ["notes","promoCode","rewardUsed","cancelReason","paidAt","acceptedAt"]) assert.equal(data.orders[0][key],undefined,key);
 assert.equal(data.orders[0].phone,""); assert.equal(data.orders[0].confirmCode,"");
 assert.deepEqual(Object.keys(data.orders[0].items[0]).sort(),["name","qty","unitPrice"]);
 assert.equal(data.total,o.total);
 const own=await srv.call("GET",`/cafes/${slug}/orders/${o.id}?confirm=${o.confirmCode}`);
 assert.equal(own.status,200);
 assert.equal(own.data.guestName,body.guestName);
 const bad=await fetch(`${srv.base}/cafes/${slug}/tabs/${o.tabId}?code=WRONG`);
 assert.equal(bad.status,401); assert.match(bad.headers.get("cache-control"),/no-store/);
});
test("New orders and calls reject malformed or out-of-range tables",async()=>{
 for(const [i,table] of ["foo1","0","1.5","13","99"].entries()){
  for(const kind of ["orders","calls"]){
   const r=await srv.call("POST",`/cafes/${slug}/${kind}`,{body:kind==="orders"?{...body,table}:{table,kind:"waiter"},headers:{"X-Forwarded-For":`10.10.1.${i+1}`}});
   assert.equal(r.status,400,JSON.stringify([table,kind,r]));
  }
 }
});

test("A changed reviewed total is refused before an order is created; old clients remain compatible",async()=>{
 const key="pricechange_fixture";
 const r=await srv.call("POST",`/cafes/${slug}/orders`,{body:{...body,clientKey:key,expectedTotal:0}});
 assert.equal(r.status,409);
 assert.equal(r.data.error.code,"PRICE_CHANGED");
 const next=await srv.call("POST",`/cafes/${slug}/orders`,{body:{...body,clientKey:key}});
 assert.equal(next.status,201);
});
