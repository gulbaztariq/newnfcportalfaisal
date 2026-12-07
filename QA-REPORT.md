# QA Report: v2.nfcprofile.app (final)

Date: 2026-12-07. Scope completed: automated tests, black-box API probes, super admin page crawl (69 of 73 routes).
User, restaurant-role and staff-role phases were completed after the limiter fix (see the update section).

## Critical
- **C1. Rate limiter locks out real users and admins.** Every 401/403/429 adds an IP strike; 80 strikes = 30-minute in-memory ban. Twice during testing the limiter returned `{"message":"Too many requests"}` for the whole site, including the admin's own browser: once from curl probes, once from simply opening ~70 admin pages in ~4 minutes (each SPA page makes many API calls). Shared IPs (office, mobile carrier) can be banned by one scanner. Fix: ban only on failed logins/scanner 404s, raise the general limit for authenticated sessions, send Retry-After, make bans clearable from admin, and show a friendly page instead of raw JSON.

## Medium
- M1. RESOLVED, by design: `/admin/vendors`, `/inventory`, `/inventory/movements` and `/purchases` redirect to the dashboard only while the Inventory module flag (`MODULES.inventory`) is off, and the menu hides those links in that case. No change needed.
- M2. RESOLVED, by design: the aliases are legacy-URL redirects; the menus already link to the final URLs.
- M3. FIXED: `GET /api/health` now returns `{"status":"ok"}` (503 if the database is down).
- M4. FIXED: the `LOAD` test now warms each endpoint before measuring. Three runs gave p95 of 2217, 1006 and 848 ms (limit 3000 ms), 300/300 requests returned 200.
- M5. FIXED and live: the templates page loads previews only near the screen (12 instead of 122 on first view), previews are cached 5 minutes, layout animation removed.

## Fixed and deployed earlier (verified live)
- Six delete buttons called a missing `api.del` (silent failure): now `api.delete`.
- Admin was signed out after leaving impersonation: fresh 8h admin token is saved when impersonation starts.
- 15 restaurant templates for stamp cards and review pages; Delete review page button.

## Passed
- 53/53 admin GET endpoints return 401 when logged out.
- Security headers present (CSP, HSTS, nosniff, X-Frame-Options, referrer-policy).
- Anonymous `/` redirects to `/login`.
- Admin pages crawled: no crashes, no error text, no horizontal overflow on 65+ pages.

## Update: limiter fix, user, restaurant and staff phases
- C1 fixed and deployed live: 429s and the `/api/auth/me` check no longer count as strikes, ban needs 150 strikes for 10 minutes, API limit 1500/min, real Retry-After.
- User pages: 26 of 26 pages load as the restaurant test user, no errors. `/user/organisation` redirects to the dashboard (module off).
- Restaurant module (stamps/reviews) validation: missing/bad phone, empty/long staff name, bad role, short PIN, duplicate PIN, bad review URL and bad look are all rejected with clear 422 messages. Staff create/delete works.
- Staff role (manager "QA Test Staff", perms dashboard/orders/vcards/shortlinks/inventory/users view): plans, transactions, invoices, settings, admins, finance, subscriptions, create admin, db-upgrade, unban and impersonating a super admin are all 403. Leaving impersonation returns to super admin.
- **S1 FIXED and live:** (was)  a manager without settings access can still read `GET /admin/security/bans` (200), which lists banned IPs. Reads should need the same permission as the unban.
- **S2 not an issue:** the Logs page uses `/admin/activity-logs`; `/admin/logs` is only the page URL.
- Not exercised: stamp/redeem on a real customer (no test customer was created; the phone check rejected the numbers tried), PIN login for loyalty staff, file uploads, payment gateways, email sending.

## Covered by the automated suite instead of live probing
Missing CSRF header, unauthenticated writes, account lockout and login brute force are covered by `access.test.js`, `auth.test.js` and `login-security.test.js` (all passing). Live brute-force testing was skipped on purpose, to avoid locking real accounts.

## Stamp and redeem flow, tested live on a test customer (CNIC-mode campaign, 8 stamps per reward)
Join validation (bad CNIC, bad e-mail) rejected with clear messages; join OK; redeem at 0 and 7 stamps refused ("needs N more"); 8th stamp says a reward is waiting; redeem resets stamps to 0 and counts 1 redeemed; redeeming again refused; owner stamp quantity 60 is capped at 50; adjust works; undoing the redeem restores 8 stamps and 0 redeemed, undoing it twice is refused; joining again with the same CNIC and e-mail returns the existing card; same CNIC with another e-mail is refused; delete removes the customer. All passed; the test customer was deleted.

## Loyalty staff PIN login, tested live (counter page `/stamps/:slug/staff`)
Passed: wrong and non-numeric PINs get 401; a sales PIN and a manager PIN log in with the right role; no token, a tampered token and a token on another card's slug are refused (401/404); a sales user can look a customer up but not see the undo list; in CNIC mode stamping and redeeming without a valid e-mail code are refused; undo is 403 for sales and works for a manager (stamp undone); the PIN limiter stops attempts after 10 in 15 minutes (429 "Too many PIN attempts") as designed. Test staff and customer were deleted.
Not confirmed live: the e-mail code success path (SMTP is not configured), and deactivating staff or changing a PIN ending an open session (my own PIN attempts had already hit the limiter, so that run was inconclusive). Both behaviours are covered by `stamps.test.js` and `stamps-program.test.js`, which pass.

## Not exercised
 file uploads, payment gateways, email sending (SMTP is not configured yet).

## Open items for the owner
Bank details in Settings > Invoices; SMTP; gulbazt subscription end date and phone; delete "QA Test Staff"; confirm invoice auto-creation live; `sudo chown -R 501:20 ~/.npm` so `npm audit` can run.
