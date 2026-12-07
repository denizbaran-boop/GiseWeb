# Gişe Web — Final Technical & Test Report

**SOFT3111 · Group 13 · 7 December 2026**

## Implementation

| Scope | Final implementation |
| --- | --- |
| FR-02 · Discover | Server-rendered and dynamic filtering share one query service. Search supports keyword, category, city, venue/district, inclusive dates and a ticket price range. An event qualifies if one of its tiers falls within both price limits. |
| FR-03–FR-06 · Zones, reservation and payment | The event detail has an interactive schematic based on the organizer’s ticket zones. It shows availability and updates quantities and the total. SQLite validates each hold transaction. Mock payment accepts optional demo invoice details, stores only the card’s last four digits and issues signed QR tickets. Existing demo tax records are identified by their fixture metadata before backfill. |
| FR-07–FR-08 · Copywriter and discovery | Claude produces description, rules and tags when configured. The template is available when the provider is missing, fails or exceeds the time budget. The recommendation carousel ranks semantic tag overlap from selected interests and confirmed, active tickets, excluding events already bought. |
| FR-09–FR-10 · Organizer | Owner-scoped sales and check-in statistics include revenue, capacity, tier sales and check-in percentage. Event details refresh analytics every 20 seconds while visible. Check-in uses the browser’s QR detector when available, then the bundled [jsQR 1.4.0 decoder](https://www.npmjs.com/package/jsqr). Manual entry remains available. |
| Reliability and validation | SQLite WAL and per-connection busy timeout, bounded retries for order/ticket code uniqueness, publishing checks, localized upload size errors, rate limits, security headers and environment-specific QR signing configuration. The assistant’s Maslak estimates use known venues or a district estimate where available. |

## Installation and reproducibility

From the repository root, install the .NET 10 SDK and run:

```bash
dotnet run --project src/Gise.Web
```

Open **http://localhost:5102**. The app applies SQLite migrations at startup and creates the demo data on an empty database. The demo password is `Gise2026!`. Example accounts are `elifkaya` (attendee), `sahnekolektif` (organizer) and `zeynep` (admin). The hosted production configuration and optional Claude key are documented in the [README](../README.md).

```bash
dotnet test
npm ci --prefix tests/Gise.E2E
npm run install:browsers --prefix tests/Gise.E2E
npm test --prefix tests/Gise.E2E
node tests/Gise.E2E/load.mjs http://localhost:5102/api/events
```

Install Chrome and Edge for those Playwright projects. The browser suite starts a separate loopback server and disposable database. The load test needs a running local server at the address supplied in its command. To generate a new Lighthouse report, point Lighthouse at the running application:

```bash
npx lighthouse@13.7.0 http://localhost:5102/ --only-categories=performance,accessibility --output=html --output-path=./lighthouse.html --chrome-flags="--headless"
```

## Test cases

All executed results below use 7 December 2026 (Istanbul). The .NET suite passed **51 tests** and Playwright passed **20 tests**. One case below may correspond to several assertions or parameterized tests.

| ID | FR / NFR | Preconditions and steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| TC-01 | FR-02 | Open a seeded catalog. Filter an İzmir/Karşıyaka fixture by city, date and an exact tier price. Repeat with a date before the event. | One matching event, then none. | Combined filters returned the fixture and excluded it when outside the interval. | Pass |
| TC-02 | FR-08 | Register a new attendee with Akustik. Open Discover. | Preference is persisted and a matching semantic event appears. | Saved interest and Akustik recommendations verified. | Pass |
| TC-03 | FR-03, FR-04, NFR-04 | In a test database, reserve zones, test insufficient stock and compete concurrently for the last seats. | Capacity is respected and an unsuccessful hold cannot consume inventory. | Existing ticketing integration suite passed capacity, expiry, replacement and concurrency checks. | Pass |
| TC-04 | FR-05, FR-06 | Pay for a held ticket using the mock card and synthetic invoice data. Open the buyer’s order. | Successful order, one inventory change, invoice data and last four card digits. | Confirmed order, expected availability, invoice and last four digits verified. | Pass |
| TC-05 | FR-09, FR-10, NFR-02 | Sign in as two attendees and one organizer. Open the fixture owner’s order, pass and PDF, and another organizer’s analytics/stats. | Owners receive access. Other attendees get 404 and the other organizer gets 403. | Owner requests succeeded and cross-account access was denied as expected. | Pass |
| TC-06 | NFR-02 | Sign in locally and submit fixture POST, PUT and DELETE requests with the token omitted. | HTTP 400 for all three verbs. | All three were rejected. | Pass |
| TC-07 | FR-01, FR-12 | Sign in as attendee, then ban that account through the admin API. Recheck API and profile. | Next API request gets 401 and the profile redirects to sign-in. | Both branches verified. | Pass |
| TC-08 | NFR-02 | Send 11 invalid login form submissions to a local test fixture. | Limit returns HTTP 429 and `Retry-After`. | The 11th submission returned both. The organizer copy endpoint also returned 429 ProblemDetails after 12 accepted calls. | Pass |
| TC-09 | NFR-02 | Submit plain text labeled as JPG in a valid organizer form, then submit a form exceeding 4 MiB. | Signature validation rejects the first and the second returns a Turkish 413 response. | Both responses and messages verified. | Pass |
| TC-10 | FR-07, NFR-05 | Simulate a provider response of HTTP 500 and one delayed beyond four seconds. | Template with semantic tags in under four seconds. | Both cases returned `template` within budget. | Pass |
| TC-11 | FR-09 | Request authorized analytics for an event with tier data. | Tier sales sum to the issued count and remaining stock matches inventory. | Counts and check-in percentage verified. | Pass |
| TC-12 | FR-07, FR-09 | Try to publish a past fixture event and a future draft without tiers. | HTTP 409 in both cases. | Both requests were rejected. | Pass |
| TC-13 | FR-05, NFR-04 | Inspect SQLite pragmas. Apply the migration to a previous-schema fixture with legacy zero tax. | WAL, 5,000 ms busy timeout and corrected demo tax. | WAL and timeout verified. The legacy migration test checks the identified fixture and preserves an unrelated order. | Pass |
| TC-14 | NFR-03 | Warm the catalog, then send 50 parallel local GETs. | All responses succeed and each takes under 600 ms. | 50/50 HTTP 200. Average **40.81 ms**, p95 **44.22 ms**, max **44.39 ms**. | Pass |
| TC-15 | FR-02, NFR-01, NFR-06, NFR-07 | At 375, 1440 and 2560 CSS px, filter the catalog, switch theme, reload and measure document overflow. | Results and theme persist with no horizontal page overflow. | See browser matrix. | See matrix |
| TC-16 | FR-03–FR-06, FR-11, NFR-01 | Choose a zone, drag the checkout sheet down, check release, reopen, pay with invoice, request the PDF. | Release returns 204. Order, invoice and PDF are available after payment. | See browser matrix. | See matrix |
| TC-17 | FR-10, NFR-07 | Disable the native detector. Verify the camera button and local decoder. In Chrome, feed an actual issued QR through a simulated camera stream and scan it twice. | The first scan is accepted and the second is rejected. | Chrome accepted the simulated scan, stopped its video stream and rejected reuse. See matrix for other engines. | See matrix |
| TC-18 | NFR-03, NFR-06 | Run Lighthouse 13.7.0 against Discover using the simulated mobile profile. | FCP under 1.5 s. Record Performance and Accessibility. | **FCP 1.05 s · Performance 100/100 · Accessibility 100/100**. [Lighthouse report](test-evidence/lighthouse.report.html). | Pass |
| TC-19 | FR-07 | Supply a valid Anthropic API key and submit copy from the organizer form. | Source is `llm` and all three outputs arrive. | An Anthropic key was unavailable for the live provider check. | Pending |
| TC-20 | FR-10, NFR-07 | Scan a generated ticket using a physical camera in native Safari. | Camera opens and scan is accepted once. | Safari 27.3 opened its physical-camera preview after permission was granted. Demo code entry was accepted. Reading a physical QR through the camera remains pending. | Pending |
| TC-21 | FR-04–FR-06, NFR-04 | Force a real uniqueness collision on an order and on the second ticket insert in a local checkout transaction. | Retry produces unique codes with one stock update per ticket. | Both SQLite constraints fired. Two final orders, three unique tickets and three consumed units remained. | Pass |
| TC-22 | NFR-02 | Start a local Production host with a generated test signing key and send an HTTP request. | HTTP redirects to HTTPS. | HTTP 307 was returned with the HTTPS location. | Pass |

The Lighthouse accessibility score covers automated checks on the audited page. It does not certify site-wide WCAG AA compliance. Load and FCP results are local measurements on macOS 27.3 using disposable demo data.

## Browser matrix

| Browser / engine | Discover & theme · 375 / 1440 / 2560 | Checkout and drag | QR |
| --- | --- | --- | --- |
| Chrome 158.0.8127.37 | Pass / Pass / Pass | Pass · 375 / 1440 / 2560 px, including simulated touch drag at 375 px | Pass · simulated live video, acceptance and reuse rejection |
| Edge 150.0.4078.83 | Pass / Pass / Pass | Pass · 375 / 1440 / 2560 px | Pass · fallback UI and decoder availability at all three widths |
| Firefox 159.0 (Playwright edition) | Pass / Pass / Pass | Pass · 375 / 1440 / 2560 px | Pass · fallback UI and decoder availability at all three widths |
| WebKit 27.2 (Playwright edition) | Pass / Pass / Pass | Pass · 375 / 1440 / 2560 px | Pass · fallback UI and decoder availability at all three widths |
| Safari 27.3 (native) | Pass · manual search and theme reload at the available window size | Pending in native Safari | Pass · physical camera preview and demo code entry. Physical QR decoding pending. |

The matrix covers the versions listed. Previous releases and a physical-device touch test are pending. Native Safari camera startup was verified. A camera scan of a physical QR remains pending. Playwright 1.65.2 ran the pinned browser projects. Firefox ran with an isolated application-data directory because macOS 27 restricts access to its shared directory from terminal-launched processes. [Playwright issue 42768](https://github.com/microsoft/playwright/issues/42768).
