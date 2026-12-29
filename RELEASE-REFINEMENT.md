# Cafes staged refinement — compatibility and cutover

This candidate deliberately does not modify current deployment roles, CORS
origins, API endpoints, QR link formats, database schema, existing records,
pricing formulas, login/password/PIN mechanisms or providers.

* **API-first deployment.** Existing clients can omit the new optional
  `expectedTotal` amount. When supplied, it is an assertion only; pricing,
  discounts and tax come from the server. Compare rounded minor units before
  any promo use or order insert; on mismatch return 409 PRICE_CHANGED.
  Older APIs ignore the optional field, so the frontend should not be
  promoted before the updated API. Existing own-order, staff and owner
  responses stay unchanged; the shared guest bill now supplies anonymous
  compatibility labels and an explicit limited item/amount projection. It
  no longer supplies other guests' private details. Historical orders
  remain readable, including tables which are no longer configured.
* Only new order / service-call submissions validate a real configured table,
  accepting old numeric and zero-padded QR identifiers. Historical links,
  role routes, and existing ordering/payment modes are preserved.
* Receipt and shared text distinguish unconfirmed order summaries from paid
  documents. Table preparation / ready does not mean paid; cash-first
  legacy status can imply staff recorded payment, but the shift revenue
  tally uses actual paidAt and excludes cancelled rows. QR and UPI intents
  do not record payments automatically; staff still verify actual tender.
  Reports show cash/UPI/card breakdown, not a reconciled drawer/shift.
* Cash-only controls hide UPI intents; entered short cash cannot advance a
  payment action. No payment gateway, transfer or refund is performed.
* Live production cannot fall back to writable local demo credentials.
  Offline simulations require explicit EXPO_PUBLIC_OFFLINE_DEMO=true in a
  development build only. Stale orders, calls and tabs cannot silently
  advance an order status, and late poll responses are scoped to session.
* Additional privacy: dynamic API no-store/no-referrer, sensitive web
  noindex/no-store, no analytics event from order/bill/checkout/staff pages.
  No new third-party scripts or provider charges.
* Known follow-up: transactional idempotency/promo/consent/order/tab
  attachment and tab closure across Postgres writers require real
  transaction-level changes and isolated Postgres integration/load tests.
  This candidate does not claim to fix those races. Username-bound session
  revocation changes require a separate coordinated re-login release.
  Existing legacy PIN auth, loyalty phone lookup, and already-issued
  public QR entry points remain; do not claim full privacy/security.

Use only fictional local seed/test data and isolated DB credentials for
preview testing. Do not create a public preview against writable production
storage, weaken access protection, or publish staff/owner/API links.
