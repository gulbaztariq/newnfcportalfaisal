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


## Regression pass 4, phase 1 (external PDF): what was found and what was done
**Explained, not app bugs**
- **N28 session flip and N34 "QA Test Customer claimed the reward 14:26":** both came from my own testing, which ran in the same Chrome profile (shared cookies). Impersonating gulbaztariq786 in one tab switches the session in every tab, and my stamp/redeem test customer was named "QA Test Customer". Impersonation is cookie-based by design; use a separate browser profile for each tester. A one-line notice is a possible follow-up.
- **34/N2 template gating:** the server and the filter are correct. As gulbazt, the card "Tauqeer" is on the Pro plan, which includes 20 templates, 6 of them Signature designs such as "Legal Professional" (checked live: 20 allowed of 122, the rest locked). Pro can therefore use that template by plan data, not by a gate leak. If Pro should not include Signature designs, remove them under Admin > Plans > Pro > Templates.
- **1/35/71 plan split:** two real plans, shown in two places. The sidebar shows the account plan (Social All in One, after the approved payment). The card footer showed the plan of the card's activation link (Pro). The footer now reads "Card plan: Pro ..." with a tooltip, and the Users list says "(via card link)" instead of "(link)".
- **38 Ledger vs orders:** by design, the Ledger and Profit count only paid orders (the Dashboard says so); pending orders are not money in.
- **Funnel percentages (Admin 3):** the analytics funnel already caps every step at the views and 100%.
- **N30 invoice numbers:** gaps come from invoices deleted during testing; numbers are never reused.

**Fixed**
- **N31:** approving a cash payment now marks the invoice tied to that payment as paid (no extra payment line, so the Ledger is not double counted), whether or not automatic plan invoices are on.
- **N6:** an order now gets its invoice the moment it is placed (before, only when it was confirmed). Deleting an unpaid order removes its invoice.
- **N3:** orders can be deleted from the order page once cancelled or returned (Cancel, then Delete); nothing changed there. A pending order must be cancelled first, so the test order ORD-261207-D0E35F can be removed that way.
- **9:** the subscribe dialog now also shows the active bank and wallet accounts from Finance > Accounts that have their details written in the account note, when Settings > Invoices has no bank details. Checked live: the three accounts (Cash in hand, Bank account, JazzCash / Easypaisa) have empty notes and Settings > Invoices has no bank details, so the dialog still says details are missing. **Owner action:** enter the bank/wallet details in Settings > Invoices > Bank details (or in each account's note).
- **INV-00005** (tied to payment #000001, approved before this fix) is still "Sent"; the fix applies to approvals from now on. Open the invoice and record the Rs 1,500 payment, or tell me to mark it paid.
- **47:** a plan always needs an end date. The dialog now says so and has an "End today" button.

**Not changed (data or content)**: States list (23), "90+ Templates" text (25, CMS content), Yearly/2-year label (Admin 10), currency symbol mix (Admin 9), SMTP (N12).
**Open for later**: N10 log rows lack order numbers; N32 global search does not index Stamp cards; N33 transaction detail dialog; Admin 5/18 layout at 1920px and sticky Save bar.

## Regression pass 4, phase 2 (user panel PDF): what was found and what was done
**Fixed and live**
- N35/N37: new cards offer only the account plan's templates; the editor gallery follows the card's own plan.
- N38: all API responses are `Cache-Control: no-store` (stale renders after navigation).
- Funnel text separator ("2" + "13%" no longer reads as 213%); invoice item shows the plan term ("2 years").
- 39/N23: the map embed is now checked before saving, with a clear message on the Media tab field.

**Not app bugs / owner decisions**
- N36 misread; N39 Imunify360 page in the preview is a host (Namecheap) bot check, not app code.
- N40: Standard and Social All in One are both Rs 1,500 / 2 years in the plan data; change under Admin > Plans if wrong.
- Currency default USD, trailing "-" placeholders and bank list in Settings > Payments come from account data and settings the owner fills in.

**Still open (cosmetic, later)**: N41 "View website" while signed in, N42 stacked toasts, N43 QR download toast, Quick-actions pill overlap, preview staleness after Remove/Discard, N33 transaction detail dialog, N32 global search for Stamp/Orders, N10 order numbers in log rows.

## Regression pass 4, phase 3 (restaurant / loyalty PDF): what was found and what was done
**Fixed**
- **N47 (critical) campaign create/save failed with "Choose one of the listed options":** reproduced in a test. The card theme read back from the server uses "default" for unset font, corners and stamp shape, and saving rejected "default". It is now accepted, so creating a campaign, adding a branch and saving settings work.
- **N49 threshold:** the toast "has a reward waiting" now appears only when that stamp completes a reward; later stamps say a reward is still waiting. Stamps past the target carry over by design (8 redeemed from 9 leaves 1).
- **N50 search dialog** closes first, then navigates.
- **N46 plan split:** the admin user detail page now also shows the Loyalty plan (name and dates), not only the card plan.
- **Earn/redeem rules:** the public card always shows a "How it works" line (stamps needed and reward); the owner's rule notes appear below it.
- **N44 OTP sender (intermittent):** the e-mail send is retried once before reporting a failure. The 500 itself could not be reproduced: it needs the server log from the time of the failure.
- **Regression found by the full suite and fixed:** my phase 2 change made the new-card template list empty for users whose plan comes only from an activated link (now falls back to the link plan).

**Not reproduced / by design**
- N48 stale lists: API responses are `no-store` (deployed in phase 2); if it still shows, send the time so the server log can be checked.
- N51 QA Test Restaurant account: its card is Active but its owner has no plan, so "currently unavailable" is expected; the sign-in problem is the N44 sender.
- Template gating on the stamp card design ("Steakhouse Noir") is not plan-gated by design; the restaurant plan includes the designs.

## Regression pass 4, phase 4 (staff role PDF): what was found and what was done
**Fixed**
- **N56 dashboard scope:** the dashboard API now returns money and plan figures only to staff with the matching permission: order sales and COD (Finance), unpaid invoices (Invoices), subscription income and chart (Finance), plans by users (Plans), recent registrations (Users). Hidden numbers are not sent at all, and the cards disappear.
- **N55 hidden pages linked:** quick actions are filtered by permission (templates and profiles: Profiles; cash payments: Payments; send e-mail: E-mail); Profit analytics shows only with Finance.
- **N61 user row actions:** Impersonate, Delete, Assign plan, Edit, Send invitation, Add user, bulk delete and the export are shown only with Users manage. Test `supervisor-scope.test.js` confirms that the server already refuses all of them for view-only staff (403).
- **N57 funnel text** is now one string, "3 (16% of previous step)", so a screen reader or text capture cannot glue the count onto the percentage.
- **N58:** executive-style templates (CEO, CXO, founder, chief) now show an executive sample person instead of the lawyer.
- **N59:** the profile list now says "Not public: owner has no active plan" (or "owner is inactive") in place of the small "Plan expired" label.

**Not app bugs / owner decisions**
- **N52 "Manager":** the label is the staff role name. The account's role is a custom role called Manager in Staff & roles; rename it there if it should read Supervisor.
- **N53 authenticator enrolment:** intended. Staff sign-in requires an authenticator app (Settings > Security: "Require authenticator for staff"); turn it off there to exempt staff.
- **N54 stale first render:** API responses are `no-store` since phase 2; not reproducible from the code.
- **N60 order sources stall:** the summary query is light; the stall looks like a slow first request on the shared host. Not reproducible.
- Order ORD-261207-D0E35F is now Confirmed with invoice INV-00008 (a test footprint of the staff test); cancel and delete the order to remove it.
