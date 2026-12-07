# QA Report: v2.nfcprofile.app (partial, super admin phase)

Date: 2026-12-07. Scope completed: automated tests, black-box API probes, super admin page crawl (69 of 73 routes).
Not completed: user, restaurant-role and staff-role phases (blocked by rate limiting, see C1).

## Critical
- **C1. Rate limiter locks out real users and admins.** Every 401/403/429 adds an IP strike; 80 strikes = 30-minute in-memory ban. Twice during testing the limiter returned `{"message":"Too many requests"}` for the whole site, including the admin's own browser: once from curl probes, once from simply opening ~70 admin pages in ~4 minutes (each SPA page makes many API calls). Shared IPs (office, mobile carrier) can be banned by one scanner. Fix: ban only on failed logins/scanner 404s, raise the general limit for authenticated sessions, send Retry-After, make bans clearable from admin, and show a friendly page instead of raw JSON.

## Medium
- M1. Several admin routes silently redirect to the dashboard: `/admin/vendors`, `/admin/inventory`, `/admin/inventory/movements`, `/admin/purchases`. Either the modules are disabled or the routes are missing; show a message instead of a silent redirect.
- M2. Aliases redirect without notice (`nfc-cards`→products, `nfc-orders`→orders, `categories`→product-categories, `guest-customers` and `contact-tags`→orders, `cms/front-settings`→cms/settings). Fine, but menus should link to the final URL.
- M3. `/api/health` returns 404, so there is no uptime check endpoint.
- M4. `LOAD` test (limits.test.js) fails on p95 latency (6444 ms vs target); suite is 591/592.
- M5. `/admin/templates` shows skeletons for a long time.

## Fixed and deployed earlier (verified live)
- Six delete buttons called a missing `api.del` (silent failure): now `api.delete`.
- Admin was signed out after leaving impersonation: fresh 8h admin token is saved when impersonation starts.
- 15 restaurant templates for stamp cards and review pages; Delete review page button.

## Passed
- 53/53 admin GET endpoints return 401 when logged out.
- Security headers present (CSP, HSTS, nosniff, X-Frame-Options, referrer-policy).
- Anonymous `/` redirects to `/login`.
- Admin pages crawled: no crashes, no error text, no horizontal overflow on 65+ pages.

## Not tested yet
User pages and field validation, restaurant roles (stamps, reviews), staff roles (impersonate "QA Test Staff"), unauthenticated write methods, missing CSRF header, login brute-force behaviour, public pages.

## Open items for the owner
Bank details in Settings > Invoices; SMTP; gulbazt subscription end date and phone; delete "QA Test Staff"; confirm invoice auto-creation live; `sudo chown -R 501:20 ~/.npm` so `npm audit` can run.
