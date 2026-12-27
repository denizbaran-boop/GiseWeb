# Gişe Web · Project 5 verification

Group 13 · SOFT3111 · 27 December 2026

## Proposal walkthrough

| Requirement | How to evaluate it |
| --- | --- |
| FR-01 | Register an attendee with Rock selected. Sign out and sign back in by email. An attendee cannot open /yonetim or create an event. |
| FR-02 | Choose Konser and İstanbul. Search for Anatolian Rock Revival. Try a date range and a price range containing ₺350. Reverse the limits to see validation. |
| FR-03 | Open that event, select Category 1 - General Admission and increase the quantity to two. Check the ₺700 total. |
| FR-04 | Click Bilet Al. The server holds stock for ten minutes. Close the sheet to release it. Open it again. |
| FR-05 | Try the declined demo card in the README, then the approved one. Confirm the included tax, optional billing information and total. |
| FR-06 | Verify two distinct ticket codes in the order and profile. Screen signatures rotate by minute. The previous minute is accepted for scan latency. Printed tickets keep a signed code. |
| FR-07 | As sahnekolektif, open Oluştur. Enter Acoustic Evening, Duman, Zorlu PSM, Beşiktaş and Rock. Click AI ile Doldur. Check two editable paragraphs, entry guidance and tags. Confirm the age with the venue. Try again on a new form without selecting a category to see the model suggestion. Set prices and quotas, select a cover and publish. The response source is llm only with a successful provider call. |
| FR-08 | Return as the new attendee. The Senin için carousel ranks matching tags using interests and prior confirmed purchases. Already purchased events are excluded. |
| FR-09 | Open the organizer’s event detail. Compare sales, revenue, tier bars and check-in percentage before and after a sale or scan. The open page refreshes every 20 seconds. |
| FR-10 | In Giriş Kontrolü select the same event and scan the pass or type its code. Repeat for a rejection. |
| FR-11 | Cancel the second unused ticket within the refund window. Check Geçmiş, the PDF status and released stock. |
| FR-12 | Report an event with Etkinliği bildir. As zeynep, use Yönetim → Etkinlikler to approve or remove it. Test bans with a demo attendee, inspect Kayıtlar, then configure categories, the featured event and tax under Platform. |

## Test evidence and boundaries

| Area | Evidence |
| --- | --- |
| Functional suite | 80 .NET test cases cover validation, APIs, access, reservations, refunds, analytics, moderation, provider simulation and error handling. |
| NFR-01 and NFR-07 | Playwright runs 36 cases across installed Chrome and Edge plus Playwright Firefox and WebKit. Discovery and checkout use 375, 1440 and 2560 px. Chrome decodes an issued QR via simulated video, publishes with fallback text and coordinates, and saves platform settings. Other engines check scanner fallback and anonymous platform access. Chat cases exercise guest discovery, local follow-ups and simulated model selections with history reset. Chrome compares personal picks to the home carousel. All engines check category and age suggestions with a simulated response. |
| NFR-02 | bcrypt cost 11. The local HTTPS launcher negotiated TLS 1.3 and rejected TLS 1.2. Mock checkout persists only the last four card digits. No real payment processor is connected. |
| NFR-03 | Warm local Release build, SQLite, 50 simultaneous filtered GETs, 50 successes. Mean 19.52 ms, p95 20.21 ms, maximum 20.93 ms. Lighthouse 13.7.0 mobile simulation on Discover measured FCP 1.23 s, performance 85/100, accessibility 100/100. Network and machine affect results. |
| NFR-04 | PostgreSQL uses transaction-scoped FOR UPDATE locks. Twelve competing buyers obtained exactly five of five places. Four concurrent payments on one hold issued one ticket. Four concurrent scans admitted one person. SQLite uses serialized writes and conditional stock updates. |
| NFR-05 | The outbound deadline is 3.8 seconds. Tests cover structured success, empty content, HTTP failure and timeout. Live OpenRouter returned draft text, rules and tags for Mor ve Ötesi at Zorlu PSM. A slower attempt exercised the template fallback. No guaranteed provider latency is claimed. |
| NFR-06 | Keyboard controls, labeled images and forms, error alerts and modal focus management. The Lighthouse score applies only to the tested home page. A full manual WCAG audit remains outstanding. |

For PostgreSQL concurrency tests set GISE_TEST_POSTGRES to a disposable database connection string with permission to create schemas, then run the following command from the solution root. Test schemas have unique names and are dropped on disposal.

```sh
dotnet test --filter 'FullyQualifiedName~Project5Tests|FullyQualifiedName~Concurrent_buyers'
```

For the optional PostgreSQL browser run, point GISE_E2E_POSTGRES at a separate empty disposable database and run `npm test --prefix tests/Gise.E2E -- --project Chrome`. This seeds and modifies that database. The ordinary browser run creates a temporary SQLite database.

To reproduce the benchmark, run a Release build on port 5102 and execute these commands from the solution root.

```sh
node tests/Gise.E2E/load.mjs 'http://127.0.0.1:5102/api/events?category=Konser&city=Istanbul&minPrice=100'
npx lighthouse@13.7.0 http://127.0.0.1:5102/ --only-categories=performance,accessibility --chrome-flags="--headless"
```
