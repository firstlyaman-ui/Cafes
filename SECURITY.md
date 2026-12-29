# Security Policy

## Supported versions

Please report issues against the latest `main` branch of Cafes.

## Reporting a vulnerability

Email **shubhamkedia25@gmail.com** with:

- Description of the issue
- Steps to reproduce (if possible)
- Impact assessment (what an attacker could do)

Please **do not** open a public GitHub issue for security-sensitive reports.
We aim to acknowledge reports within a few days.

## Non-security bugs

Use the Bug report issue template on GitHub.

### Legacy PIN-only client migration
The web app signs in with café user ID, password and PIN, then uses a scoped bearer token. The API supports a staged cutover: after confirming old installed clients have migrated and accounts can sign in with full credentials, set `ALLOW_LEGACY_PIN_AUTH=false` to reject both legacy PIN headers and PIN-only token issuance. This does not invalidate already-issued valid bearer tokens. Do not switch the setting until real account owners have confirmed readiness. The public sample order is a separate local-only simulation; it cannot send kitchen requests, collect customer details, or sign into actual staff/owner accounts.
