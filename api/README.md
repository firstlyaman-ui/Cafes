# Cafes API

Express API. Set DATABASE_URL for Postgres (Neon). Without it, local/dev uses SQLite/sql.js. On Vercel or when NODE_ENV=production, a missing DATABASE_URL fails closed instead of falling back to SQLite.

Neon terms: https://vercel.com/aman-42f1/~/integrations/accept-terms/neon?source=cli
Then: npx vercel integration add neon --scope aman-42f1 -p free_v3 -m region=iad1 -m auth=false -n cafeqr-db

Env: DATABASE_URL, CORS_ORIGINS, ORDER_RATE_LIMIT, SESSION_SECRET (required in production, 32+ bytes), ALLOW_DEMO_SEED, BILL_RATE_LIMIT, SCAN_RATE_LIMIT
Health: GET /health -> { ok, db, driver, version }
Errors: { error: { code, message } }
