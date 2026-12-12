import { useFocusEffect, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { confirmOnce } from "@/lib/confirm";
import { LoginGate } from "@/components/LoginGate";
import { ActionStrip, SwipePager } from "@/components/SwipePager";
import { ownerSetupPath } from "@/lib/appRole";
import { Btn, Chip, Field, Loading, Screen } from "@/components/ui";
import { changeDue, daySummary, parseCash, prepProgress, quickTenders } from "@/lib/kitchen";
import { printReceiptText } from "@/lib/print";
import { playCashTaken, playNewOrder, unlockSound } from "@/lib/sound";
import { money, nextStatus, nextStatusLabel, statusLabel, tableLabel, timeAgo } from "@/lib/format";
import { buildReceiptText, diningLabel } from "@/lib/share";
import { useStore } from "@/lib/store";
import { hapticMedium, hapticSuccess } from "@/lib/haptics";
import { borderWidth, colors, radius, shadow } from "@/lib/theme";
import type { CafeProfile, MenuItem, Order, OrderStatus, PaymentMethod, ServiceCall, TableBill } from "@/lib/types";
import { optionBlurb } from "@/lib/format";

/** Kitchen ticket: what to make, for which table, with options and the guest's note. No prices. */
/** "Flat white + Croissant" for a combo line, so the kitchen knows what to make. */
function comboParts(item: MenuItem | undefined, menu: MenuItem[]): string {
  return (item?.includes || [])
    .map((id) => menu.find((m) => m.id === id)?.name)
    .filter(Boolean)
    .join(" + ");
}

function kitchenTicketText(cafe: CafeProfile, order: Order, menu: MenuItem[]): string {
  const lines = [
    `KITCHEN TICKET  ${order.id}`,
    `${tableLabel(order.table)} · ${diningLabel(order.diningOption)}`,
    new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    "------------------------------",
  ];
  for (const l of order.items) {
    const item = menu.find((i) => i.id === l.itemId);
    lines.push(`${l.qty} x ${l.name}`);
    const blurb = item ? optionBlurb({ milk: l.milk, extraShot: l.extraShot, selections: l.selections, item }, undefined, cafe) : "";
    if (blurb) lines.push(`    ${blurb}`);
    const parts = comboParts(item, menu);
    if (parts) lines.push(`    = ${parts}`);
  }
  if (order.notes) {
    lines.push("------------------------------", `NOTE: ${order.notes}`);
  }
  return lines.join("\n");
}

function minsAgo(ts: number, now: number) {
  const m = Math.max(0, Math.floor((now - ts) / 60000));
  return m < 1 ? "just now" : `${m} min ago`;
}

/** Tables asking for a waiter or the bill. */
function CallsBanner({ calls, now, onDone }: { calls: ServiceCall[]; now: number; onDone: (id: number) => void }) {
  if (!calls.length) return null;
  return (
    <View style={styles.calls} accessibilityLiveRegion="polite">
      <Text style={styles.callsH}>TABLES ASKING · {calls.length}</Text>
      {calls.map((c) => (
        <View key={c.id} style={styles.callRow}>
          <Text style={styles.callTxt}>
            {tableLabel(c.table)} · {c.kind === "bill" ? "wants the bill" : "wants a waiter"} · {minsAgo(c.createdAt, now)}
          </Text>
          <Pressable onPress={() => onDone(c.id)} style={styles.callDone} accessibilityRole="button" accessibilityLabel={`Done, ${tableLabel(c.table)}`}>
            <Text style={styles.callDoneTxt}>Done</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const FILTERS: (OrderStatus | "all")[] = ["all", "new", "preparing", "ready", "paid", "cancelled"];
const OPEN: OrderStatus[] = ["new", "preparing", "ready"];

/** Prep timer bar: green while on time, red once past the estimated wait. */
function PrepBar({ order, now }: { order: Order; now: number }) {
  const p = prepProgress(order, now);
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${Math.round(p.ratio * 100)}%`, backgroundColor: p.late ? colors.danger : colors.ready }]} />
      </View>
      <Text style={[styles.barTxt, p.late && { color: colors.danger }]}>
        {Math.floor(p.elapsedMin)} of {p.targetMin} min{p.late ? " · running late" : ""}
      </Text>
    </View>
  );
}

/** Cash counter for a new ticket: type or tap what the guest handed over, see the change. */
function CashCounter({ total, currency }: { total: number; currency: string }) {
  const [given, setGiven] = useState("");
  const tendered = parseCash(given);
  const diff = changeDue(total, tendered);
  return (
    <View style={styles.cashBox}>
      <Text style={styles.dueLbl}>CASH COUNTER</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {quickTenders(total, currency).map((v) => (
          <Pressable key={v} onPress={() => setGiven(String(v))} style={styles.tender} accessibilityRole="button" accessibilityLabel={`Guest gave ${money(v, currency)}`}>
            <Text style={styles.tenderTxt}>{money(v, currency)}</Text>
          </Pressable>
        ))}
      </View>
      <Field placeholder="Cash given" keyboardType="decimal-pad" value={given} onChangeText={setGiven} />
      {given ? (
        <Text style={[styles.changeTxt, diff < 0 && { color: colors.danger }]}>
          {diff >= 0 ? `Change to give: ${money(diff, currency)}` : `Still short: ${money(-diff, currency)}`}
        </Text>
      ) : null}
    </View>
  );
}

function TableBillCard({
  bill,
  currency,
  now,
  onClose,
  onReopen,
}: {
  bill: TableBill;
  currency: string;
  now: number;
  onClose: (id: string, m: PaymentMethod) => void;
  onReopen: (id: string) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const closed = bill.status === "closed";
  const canUndo = closed && !!bill.canUndoUntil && bill.canUndoUntil > now;
  const live = bill.orders.filter((o) => o.status !== "cancelled");
  const label = method === "cash" ? "Cash received" : method === "upi" ? "UPI received" : "Card paid";
  return (
    <View style={[styles.ticket, closed && { opacity: 0.75 }]}>
      <View style={styles.ticketTop}>
        <Text style={styles.tid}>{tableLabel(bill.table)}</Text>
        <View style={[styles.st, closed && { backgroundColor: colors.ready }]}>
          <Text style={styles.stTxt}>{closed ? "PAID" : "OPEN BILL"}</Text>
        </View>
      </View>
      <Text style={styles.ago}>
        {live.length} order{live.length === 1 ? "" : "s"} · opened {timeAgo(bill.openedAt)}
        {bill.code ? ` · bill code ${bill.code}` : ""}
      </Text>
      {live.map((o) => (
        <Text key={o.id} style={styles.line}>
          {o.id} · {o.guestName || "Guest"} · {statusLabel(o.status)} · {money(o.total, currency)}
        </Text>
      ))}
      <View style={styles.dueRow}>
        <Text style={styles.dueLbl}>{closed ? (bill.invoiceNo ? `BILL ${bill.invoiceNo}` : "PAID") : "TABLE TOTAL"}</Text>
        <Text style={styles.dueAmt}>{money(bill.total, currency)}</Text>
      </View>
      {!closed && bill.notServed > 0 ? (
        <Text style={styles.acceptHint}>
          {bill.notServed} order{bill.notServed === 1 ? " is" : "s are"} still being made. Serve them before closing the bill.
        </Text>
      ) : null}
      {!closed && bill.notServed === 0 && live.length ? (
        <>
          <View style={styles.payRow} accessibilityRole="radiogroup" accessibilityLabel="How the table paid">
            {(["cash", "upi", "card"] as PaymentMethod[]).map((m) => (
              <Pressable
                key={m}
                onPress={() => setMethod(m)}
                accessibilityRole="radio"
                accessibilityState={{ selected: method === m }}
                style={[styles.payChip, method === m && styles.payChipOn]}
              >
                <Text style={[styles.payChipTxt, method === m && styles.payChipTxtOn]}>
                  {m === "cash" ? "Cash" : m === "upi" ? "UPI" : "Card"}
                </Text>
              </Pressable>
            ))}
          </View>
          {method === "cash" ? <CashCounter total={bill.total} currency={currency} /> : null}
          <Btn
            label={`${label} · Close table`}
            variant="gold"
            onPress={() =>
              confirmOnce(`Close ${tableLabel(bill.table)} bill`, `${money(bill.total, currency)} ${label.toLowerCase()}.`, () => {
                void hapticMedium();
                playCashTaken();
                onClose(bill.id, method);
              })
            }
          />
        </>
      ) : null}
      {canUndo ? (
        <Btn
          label="Undo, reopen bill"
          variant="outline"
          onPress={() => {
            void hapticMedium();
            onReopen(bill.id);
          }}
        />
      ) : null}
    </View>
  );
}

function Ticket({
  order,
  cafe,
  currency,
  now,
  onAdvance,
  onReject,
  onUndo,
  onAccept,
  menu,
}: {
  order: Order;
  menu: MenuItem[];
  cafe: CafeProfile;
  currency: string;
  now: number;
  onAdvance: (id: string, s: OrderStatus, paymentMethod?: PaymentMethod) => void;
  onReject: (id: string) => void;
  onUndo: (id: string) => void;
  onAccept: (id: string) => void;
}) {
  const waitingAccept = order.status === "new" && !order.acceptedAt;
  const canUndo = !!order.canUndoUntil && order.canUndoUntil > now;
  const nxt = nextStatus(order.status);
  // On a table bill the guest pays once at the end, so nothing is due on the ticket itself.
  const onTab = !!order.tabId;
  // Cash-first: only `new` still awaits cash; preparing/ready already approved.
  const due = order.status === "new" && !onTab;
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const primaryRaw = nextStatusLabel(order.status, order.confirmCode);
  const primary = onTab && order.status === "new" ? "Start making" : due && primaryRaw ? primaryRaw.replace(/^Cash received/, method === "cash" ? "Cash received" : method === "upi" ? "UPI received" : "Card paid") : primaryRaw;
  return (
    <View style={styles.ticket}>
      <View style={styles.ticketTop}>
        <Text style={styles.tid}>{order.id}</Text>
        <View style={[styles.st, order.status === "ready" && { backgroundColor: colors.ready }, (order.status === "paid" || order.status === "cancelled") && { backgroundColor: colors.muted }]}>
          <Text style={styles.stTxt}>{statusLabel(order.status).toUpperCase()}</Text>
        </View>
      </View>
      <Text style={styles.table}>
        {tableLabel(order.table)} · {diningLabel(order.diningOption)} · {order.guestName}
      </Text>
      {!onTab && order.status === "new" && order.confirmCode ? (
        <View style={styles.pinBox}>
          <Text style={styles.pinLbl}>ORDER · PIN</Text>
          <Text style={styles.pinId}>{order.id}</Text>
          <Text style={styles.pinCode}>{order.confirmCode}</Text>
        </View>
      ) : null}
      <Text style={styles.ago}>{timeAgo(order.createdAt)}</Text>
      {order.items.map((l, i) => (
        <Text key={`${l.itemId}-${l.milk ?? ""}-${l.extraShot ? "x" : ""}-${i}`} style={styles.line}>
          {l.qty}× {l.name}
          {comboParts(menu.find((m) => m.id === l.itemId), menu) ? (
            <Text style={styles.comboParts}>{"\n"}   = {comboParts(menu.find((m) => m.id === l.itemId), menu)}</Text>
          ) : null}
        </Text>
      ))}
      {order.notes ? <Text style={styles.notes}>Note: {order.notes}</Text> : null}
      {order.status === "cancelled" && order.cancelReason ? (
        <Text style={styles.notes}>{order.cancelReason}</Text>
      ) : null}
      {order.status === "preparing" ? <PrepBar order={order} now={now} /> : null}
      {waitingAccept ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.acceptHint}>New order. Accept it so the guest knows you have it.</Text>
          <Btn
            label="Accept order"
            variant="gold"
            onPress={() => {
              void hapticMedium();
              onAccept(order.id);
            }}
          />
          <Btn
            label="Reject"
            variant="outline"
            onPress={() =>
              confirmOnce("Reject order", "The guest will see that the cafe couldn't take it.", () => {
                void hapticMedium();
                onReject(order.id);
              })
            }
          />
        </View>
      ) : null}
      <View style={styles.dueRow}>
        <Text style={styles.dueLbl}>
          {due
            ? "AMOUNT DUE"
            : onTab && order.status !== "paid" && order.status !== "cancelled"
              ? "ON TABLE BILL"
              : order.status === "cancelled"
              ? "CANCELLED"
              : order.paymentMethod === "upi"
                ? "PAID BY UPI"
                : order.paymentMethod === "card"
                  ? "PAID BY CARD"
                  : "CASH TAKEN"}
        </Text>
        <Text style={styles.dueAmt}>{money(order.total, currency)}</Text>
      </View>
      {due && !waitingAccept ? (
        <View style={styles.payRow} accessibilityRole="radiogroup" accessibilityLabel="How the guest paid">
          {(["cash", "upi", "card"] as PaymentMethod[]).map((m) => (
            <Pressable
              key={m}
              onPress={() => setMethod(m)}
              accessibilityRole="radio"
              accessibilityState={{ selected: method === m }}
              style={[styles.payChip, method === m && styles.payChipOn]}
            >
              <Text style={[styles.payChipTxt, method === m && styles.payChipTxtOn]}>
                {m === "cash" ? "Cash" : m === "upi" ? "UPI" : "Card"}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {due && !waitingAccept && method === "cash" ? <CashCounter total={order.total} currency={currency} /> : null}
      {nxt && !waitingAccept ? (
        <Btn
          label={primary || "Advance"}
          onPress={() => {
            confirmOnce(primary || "Confirm", "Are you sure?", () => {
              void hapticMedium();
              if (due) playCashTaken();
              onAdvance(order.id, nxt, due ? method : undefined);
            });
          }}
          variant={order.status === "new" ? "gold" : "dark"}
        />
      ) : null}
      {Platform.OS === "web" && !waitingAccept && (order.status === "new" || order.status === "preparing") ? (
        <Btn
          label="Print kitchen ticket"
          variant="outline"
          onPress={() => {
            if (!printReceiptText(`Kitchen ${order.id}`, kitchenTicketText(cafe, order, menu))) {
              window.alert("Allow pop-ups for this site to print tickets.");
            }
          }}
        />
      ) : null}
      {Platform.OS === "web" && order.status !== "new" && order.status !== "cancelled" ? (
        <Btn
          label="Print receipt"
          variant="outline"
          onPress={() => {
            if (!printReceiptText(`Receipt ${order.id}`, buildReceiptText(cafe, order, menu))) {
              window.alert("Allow pop-ups for this site to print receipts.");
            }
          }}
        />
      ) : null}
      {canUndo ? (
        <Btn
          label="Undo last change"
          variant="outline"
          onPress={() => {
            void hapticMedium();
            onUndo(order.id);
          }}
        />
      ) : null}
      {OPEN.includes(order.status) && !waitingAccept ? (
        <Btn
          label="Cancel"
          variant="outline"
          onPress={() => {
            const msg =
              onTab
                ? "It comes off the table's bill."
                : order.status === "new"
                ? "The guest hasn't paid yet."
                : "Cash was already taken. Give the guest their money back.";
            confirmOnce("Cancel order", msg, () => {
              void hapticMedium();
              onReject(order.id);
            });
          }}
        />
      ) : null}
    </View>
  );
}

export default function Staff() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const {
    ready,
    staffOk,
    setStaffOk,
    orders,
    cafe,
    cafeSlug,
    apiOnline,
    setOrderStatus,
    undoOrderStatus,
    rejectOrder,
    acceptOrder,
    calls,
    refreshCalls,
    closeCall,
    tabs,
    refreshTabs,
    closeTab,
    reopenTab,
    loadCafe,
    refreshOrders,
    refreshCafeList,
    loginWithCredentials,
    items,
  } = useStore();
  const [filter, setFilter] = useState<OrderStatus | "all">("all");
  const [picked, setPicked] = useState(String(params.slug || cafeSlug || "velvet-bean"));
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(true);
  const [actionErr, setActionErr] = useState("");
  const seenNew = useRef<Set<string> | null>(null);

  // Re-render prep timers and the undo window every 5 s.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  // Chime when a new ticket appears (not for the ones already there on load).
  useEffect(() => {
    const ids = orders.filter((o) => o.status === "new").map((o) => o.id);
    if (seenNew.current === null) {
      seenNew.current = new Set(ids);
      return;
    }
    const fresh = ids.some((id) => !seenNew.current!.has(id));
    ids.forEach((id) => seenNew.current!.add(id));
    if (fresh && soundOn && staffOk) playNewOrder();
  }, [orders, soundOn, staffOk]);

  // Chime when a table asks for a waiter or the bill.
  const seenCalls = useRef<Set<number> | null>(null);
  useEffect(() => {
    const ids = calls.map((c) => c.id);
    if (seenCalls.current === null) {
      seenCalls.current = new Set(ids);
      return;
    }
    const fresh = ids.some((id) => !seenCalls.current!.has(id));
    ids.forEach((id) => seenCalls.current!.add(id));
    if (fresh && soundOn && staffOk) playNewOrder();
  }, [calls, soundOn, staffOk]);

  useFocusEffect(
    useCallback(() => {
      void refreshCafeList();
      void loadCafe(String(params.slug || picked || cafeSlug || "velvet-bean"));
      if (staffOk) void refreshOrders();
    }, [refreshCafeList, loadCafe, params.slug, picked, cafeSlug, staffOk, refreshOrders]),
  );

  useEffect(() => {
    const slug = String(params.slug || picked || "velvet-bean");
    setPicked(slug);
    void loadCafe(slug);
  }, [params.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // The board asks only for orders that changed since its last check, every 4 s,
  // and stops while the tab is hidden (it catches up the moment it's shown again).
  useEffect(() => {
    if (!staffOk || !apiOnline) return;
    const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
    void refreshOrders();
    void refreshCalls();
    void refreshTabs();
    const id = setInterval(() => {
      if (!hidden()) {
        void refreshOrders();
        void refreshCalls();
        void refreshTabs();
      }
    }, 4000);
    const onShow = () => {
      if (!hidden()) {
        void refreshOrders();
        void refreshCalls();
        void refreshTabs();
      }
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onShow);
    };
  }, [staffOk, apiOnline, cafeSlug, refreshOrders, refreshCalls, refreshTabs]);

  const list = useMemo(() => {
    const src = orders.slice().sort((a, b) => b.createdAt - a.createdAt);
    if (filter === "all") return src;
    return src.filter((o) => o.status === filter);
  }, [orders, filter]);

  const cur = cafe.currency || "USD";
  const openBills = tabs.filter((b) => b.status === "open" || (b.canUndoUntil || 0) > now);
  const openBillTotal = tabs.filter((b) => b.status === "open").reduce((n, b) => n + b.total, 0);
  const due = orders.filter((o) => o.status === "new" && !o.tabId).reduce((n, o) => n + o.total, 0) + openBillTotal;
  const slug = cafe.slug || cafeSlug || picked;
  const today = useMemo(() => daySummary(orders, now), [orders, now]);

  if (!ready) return <Loading />;
  if (!staffOk) {
    return (
      <LoginGate
        role="staff"
        title="Cafes staff sign-in"
        onLogin={async (input) => {
          const r = await loginWithCredentials({ role: "staff", ...input });
          if (r.ok) {
            setPicked(r.slug);
            void hapticSuccess();
          }
          return r;
        }}
      />
    );
  }

  const openNew = orders.filter((o) => o.status === "new" && !o.tabId);
  const pinHint = openNew[0];

  return (
    <Screen maxWidth={1080}>
      <View style={styles.top}>
        <View style={{ flexShrink: 1, minWidth: 140 }}>
          <Text style={styles.k}>
            {cafe.name} · {apiOnline ? "LIVE" : "LOCAL"}
          </Text>
          <Text style={styles.h}>STAFF BOARD</Text>
        </View>
        <ActionStrip>
          <Btn label="QR sheet" href="/staff/qr" variant="gold" />
          <Btn
            label={soundOn ? "Sound on" : "Sound off"}
            variant="outline"
            onPress={() => {
              unlockSound();
              setSoundOn((v) => !v);
            }}
          />
          <Btn label="Owner" href={ownerSetupPath(slug) as any} variant="outline" />
          <Btn label="Sign out" onPress={() => setStaffOk(false)} variant="outline" />
        </ActionStrip>
      </View>

      <CallsBanner calls={calls} now={now} onDone={(id) => void closeCall(id)} />

      <View style={styles.card}>
        <Text style={styles.section}>This café</Text>
        <Text style={styles.swipeHint}>Swipe · Café · Today · Cash due · PIN hint</Text>
        <SwipePager
          accessibilityPrefix="Staff café"
          minHeight={110}
          slides={[
            {
              key: "cafe",
              label: "Café",
              content: (
                <>
                  <Text style={styles.carouselKicker}>Café</Text>
                  <Text style={styles.carouselTitle}>{cafe.name}</Text>
                  <Text style={styles.carouselMeta}>{slug} · {apiOnline ? "Live API" : "Offline"}</Text>
                </>
              ),
            },
            {
              key: "today",
              label: "Today",
              content: (
                <>
                  <Text style={styles.carouselKicker}>Today</Text>
                  <Text style={styles.carouselTitle}>{money(today.revenue, cur)}</Text>
                  <Text style={styles.carouselMeta}>
                    {today.orders} order{today.orders === 1 ? "" : "s"} · avg {money(today.average, cur)} · {today.open} open
                    {today.cancelled ? ` · ${today.cancelled} cancelled` : ""}
                  </Text>
                  {today.topItem ? (
                    <Text style={styles.carouselMeta}>
                      Best seller: {today.topItem.name} ({today.topItem.qty})
                    </Text>
                  ) : null}
                </>
              ),
            },
            {
              key: "cash",
              label: "Cash due",
              content: (
                <>
                  <Text style={styles.carouselKicker}>Cash due</Text>
                  <Text style={styles.carouselTitle}>{money(due, cur)}</Text>
                  <Text style={styles.carouselMeta}>
                    {openNew.length} ticket{openNew.length === 1 ? "" : "s"} awaiting cash
                    {tabs.some((b) => b.status === "open")
                      ? ` · ${tabs.filter((b) => b.status === "open").length} open table bill${tabs.filter((b) => b.status === "open").length === 1 ? "" : "s"}`
                      : ""}
                  </Text>
                </>
              ),
            },
            {
              key: "pin",
              label: "PIN hint",
              content: (
                <>
                  <Text style={styles.carouselKicker}>PIN find hint</Text>
                  {pinHint ? (
                    <>
                      <Text style={styles.carouselTitle}>{pinHint.id}</Text>
                      <Text style={styles.carouselMeta}>
                        Ask guest for order # + PIN · table {String(pinHint.table).padStart(2, "0")}
                        {pinHint.confirmCode ? ` · PIN ${pinHint.confirmCode}` : ""}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.carouselTitle}>No open PINs</Text>
                      <Text style={styles.carouselMeta}>New tickets show order # and PIN here</Text>
                    </>
                  )}
                </>
              ),
            },
          ]}
        />
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 16 }}>
        {FILTERS.map((f) => (
          <Chip key={f} label={f === "all" ? "All" : statusLabel(f)} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>

      {actionErr ? (
        <Text accessibilityRole="alert" style={[styles.notes, { marginBottom: 12 }]}>
          {actionErr}
        </Text>
      ) : null}

      {openBills.length ? (
        <View style={{ marginBottom: 16 }}>
          <Text style={styles.colH}>TABLE BILLS · {tabs.filter((b) => b.status === "open").length} OPEN</Text>
          <View style={styles.board}>
            {openBills.map((b) => (
              <View key={b.id} style={styles.col}>
                <TableBillCard
                  bill={b}
                  currency={cur}
                  now={now}
                  onClose={(id, m) => {
                    setActionErr("");
                    void closeTab(id, m).then((r) => {
                      if (!r.ok) setActionErr(`${tableLabel(b.table)}: ${r.error}`);
                    });
                  }}
                  onReopen={(id) => {
                    setActionErr("");
                    void reopenTab(id).then((r) => {
                      if (!r.ok) setActionErr(`${tableLabel(b.table)}: ${r.error}`);
                    });
                  }}
                />
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.board}>
        {(["new", "preparing", "ready", "paid", "cancelled"] as OrderStatus[])
          .filter((col) => (filter === "all" ? col !== "cancelled" && col !== "paid" : filter === col))
          .map((col) => {
            // Orders still waiting to be accepted come first in the New column.
            const colOrders = orders
              .filter((o) => o.status === col)
              .sort((a, b) => Number(!!a.acceptedAt) - Number(!!b.acceptedAt));
            const toAccept = col === "new" ? colOrders.filter((o) => !o.acceptedAt).length : 0;
            return (
              <View key={col} style={styles.col}>
                <Text style={styles.colH}>
                  {statusLabel(col).toUpperCase()} · {colOrders.length}
                  {toAccept ? ` · ${toAccept} TO ACCEPT` : ""}
                </Text>
                {colOrders.map((o) => (
                  <Ticket
                    key={o.id}
                    order={o}
                    menu={items}
                    cafe={cafe}
                    currency={cur}
                    now={now}
                    onAdvance={(id, s, pm) => {
                      setActionErr("");
                      void setOrderStatus(id, s, pm).then((r) => {
                        if (!r.ok) setActionErr(`${id}: ${r.error}`);
                      });
                    }}
                    onReject={(id) => {
                      setActionErr("");
                      const o = orders.find((x) => x.id === id);
                      void rejectOrder(id, o && !o.acceptedAt ? "The cafe couldn't take this order" : undefined);
                    }}
                    onAccept={(id) => {
                      setActionErr("");
                      void acceptOrder(id).then((r) => {
                        if (!r.ok) setActionErr(`${id}: ${r.error}`);
                      });
                    }}
                    onUndo={(id) => {
                      setActionErr("");
                      void undoOrderStatus(id).then((r) => {
                        if (!r.ok) setActionErr(`${id}: ${r.error}`);
                      });
                    }}
                  />
                ))}
                {!colOrders.length ? <Text style={styles.empty}>None</Text> : null}
              </View>
            );
          })}
      </View>

      {filter !== "all" && !list.length ? (
        <Text style={styles.empty}>No {statusLabel(filter as OrderStatus).toLowerCase()} tickets.</Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  comboParts: { fontSize: 13, fontWeight: "500", color: colors.muted },
  calls: { borderWidth: 2, borderColor: colors.gold, backgroundColor: colors.goldSoft, borderRadius: radius, padding: 12, marginBottom: 16, gap: 8 },
  callsH: { fontSize: 12, fontWeight: "800", letterSpacing: 1.4, color: colors.ink },
  callRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  callTxt: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.ink },
  callDone: { minHeight: 44, minWidth: 64, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  callDoneTxt: { color: colors.white, fontWeight: "800" },
  acceptHint: { fontSize: 14, fontWeight: "700", color: colors.ink },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 16, flexWrap: "nowrap" },
  k: { fontSize: 11, fontWeight: "800", letterSpacing: 2, color: colors.gold, textTransform: "uppercase" },
  h: { fontSize: 28, fontWeight: "800", letterSpacing: 0.6, color: colors.ink, marginTop: 6 },
  sub: { color: colors.muted, marginTop: 6, fontWeight: "600" },
  board: { flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" },
  col: { flexGrow: 1, flexBasis: 240, gap: 10, minWidth: 220 },
  colH: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.6,
    color: colors.ink,
    borderBottomWidth: 1,
    borderColor: colors.line,
    paddingBottom: 8,
  },
  ticket: {
    backgroundColor: colors.white,
    borderWidth,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 14,
    gap: 8,
    ...shadow.card,
  },
  ticketTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  tid: { fontWeight: "800", letterSpacing: 1, color: colors.ink },
  st: { backgroundColor: colors.ink, paddingHorizontal: 8, paddingVertical: 3 },
  stTxt: { color: colors.gold, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  table: { fontWeight: "800", color: colors.ink, fontSize: 13 },
  code: { fontSize: 16, fontWeight: "800", letterSpacing: 2, color: colors.gold },
  pinBox: {
    backgroundColor: colors.ink,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 8,
    gap: 4,
    marginVertical: 4,
  },
  pinLbl: { color: colors.gold, fontSize: 10, fontWeight: "800", letterSpacing: 1.6 },
  pinId: { color: colors.white, fontSize: 14, fontWeight: "800", letterSpacing: 0.4 },
  pinCode: { color: colors.gold, fontSize: 28, fontWeight: "800", letterSpacing: 6, marginTop: 2 },
  ago: { color: colors.muted, fontSize: 12 },
  line: { fontSize: 13, color: colors.ink },
  notes: { fontSize: 12, color: colors.muted, fontStyle: "italic" },
  dueRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 4, marginBottom: 4 },
  dueLbl: { fontSize: 10, fontWeight: "800", letterSpacing: 1.4, color: colors.muted },
  dueAmt: { fontWeight: "800", fontSize: 16, color: colors.ink },
  payRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  payChip: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  payChipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  payChipTxt: { fontWeight: "700", fontSize: 13, color: colors.ink },
  payChipTxtOn: { color: colors.white },
  empty: { color: colors.muted, fontSize: 13, marginTop: 8 },
  barTrack: { height: 6, backgroundColor: colors.wash, borderRadius: 3, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3 },
  barTxt: { fontSize: 11, fontWeight: "700", color: colors.muted },
  cashBox: { gap: 8, borderTopWidth: 1, borderColor: colors.line, paddingTop: 8 },
  tender: { borderWidth: 1, borderColor: colors.ink, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.white },
  tenderTxt: { fontWeight: "800", fontSize: 12, color: colors.ink },
  changeTxt: { fontWeight: "800", fontSize: 14, color: colors.ready },
  card: {
    backgroundColor: colors.white,
    borderWidth,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 16,
    gap: 8,
    marginBottom: 16,
    ...shadow.card,
  },
  section: { fontSize: 13, fontWeight: "800", letterSpacing: 1.2, color: colors.ink, textTransform: "uppercase" },
  swipeHint: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: colors.muted },
  carouselKicker: { fontSize: 10, fontWeight: "800", letterSpacing: 1.4, color: colors.gold, textTransform: "uppercase", marginBottom: 6 },
  carouselTitle: { fontSize: 20, fontWeight: "800", color: colors.ink, letterSpacing: 0.2 },
  carouselMeta: { fontSize: 12, color: colors.muted, marginTop: 4, fontWeight: "600" },
});
