# Gişe Web

Event ticketing and AI-assisted discovery platform — **SOFT3111 Internet and Web Programming, Project #5 · Final submission**, Group 13, Işık University.

| Group member | Student ID |
| --- | --- |
| Deniz Baran | 23COMP1010 |
| Alper Erol | 23COMP1043 |
| Emre Kendirci | 23COMP1008 |

See the [proposal walkthrough and test results](docs/Project5.md) for FR-01 through FR-12 and the seven non-functional requirements.

## Revisions since Project #4

- Added venue coordinates and map pins, a complete proposal example for Anatolian Rock Revival, and Rock as a selectable genre. Invalid date and price ranges now explain how to correct the search.
- Added reporting and admin review of listings. Organizers cannot reverse an administrative takedown. The Platform tab controls categories, a featured listing and the included demo tax. It also shows response times, API error rates and failed payments without request bodies.
- Corrected revenue after refunds, rejected payment after a sale closes and prevented a stale form from silently changing a buyer’s price. Screen QR codes rotate while PDFs and paper copies remain scannable.
- Improved mobile navigation, cover labels, organizer analytics and template fallback when AI output is incomplete. Text written while a generation is in progress is preserved.
- Added a PostgreSQL option for row locking, a local TLS 1.3 launcher, a fourth SQLite migration, an updated SQL script and regression tests.

## Known limitations and remaining checks

- Use demo data only. Payments and refunds are simulated. Selection is by ticket zone and quantity. Individual numbered seats are not assigned. Gişe Asistan uses OpenRouter for catalog and ticket questions when configured. The organizer copywriter uses the same OpenRouter key. A separately configured Anthropic provider remains available when no OpenRouter key is present.
- Live Claude generation needs a valid key and an available model. Override `Gise__Ai__Model` if needed. Live Anthropic generation, a physical Safari camera scan, two consecutive releases of each browser and full manual WCAG 2.1 AA conformance were not verified. WebKit provides engine coverage.
- API diagnostics retain 500 requests per running process. The audit trail is persistent. The featured listing disappears when unpublished or past. Example inventory includes seats reserved outside this application, so seeded occupied places can exceed in-app sales.
- The quick local profile uses HTTP on loopback. For TLS 1.3 use the HTTPS instructions below. On hosted systems configure the public TLS endpoint, persistent uploads and database storage. Demo accounts and one-click login are for classroom evaluation only.

---

## 1. Implemented functionality

The static screens from Project #2 are now a working web application: Razor views rendered by a **C# / ASP.NET Core MVC** backend (same design and navigation as Project #2), a **relational SQLite database**, and **JavaScript** that talks to the backend with `fetch` and JSON.

**Accounts and roles** — registration, sign-in and sign-out with three roles (Attendee, Organizer, Admin); account settings (username with live availability check, e-mail, password with strength meter); light/dark mode.

**Workflows implemented end to end**

| # | Workflow | Steps |
| --- | --- | --- |
| 1 | **Buy tickets** (Attendee) | Search and filter events without page reload → choose ticket tiers → hold seats for 10 minutes → review subtotal, included demo tax and total → mock card payment → one signed QR per ticket → *Profil → Biletlerim*: view upcoming/past tickets, download PDFs and cancel within the event’s refund window |
| 2 | **Manage events** (Organizer) — full CRUD | **Create** an event with ticket tiers, cover image, an optional artist and a refund window (48 h by default) → optionally generate a description with "AI ile Doldur" → publish or save as draft → track sales and check-in under *Profil → Etkinliklerim* → edit details, tiers and capacities → delete while there are no orders or unpublish |
| 3 | **Door check-in** (Organizer) | *Giriş Kontrolü* → choose event → type the ticket code or scan the QR with the camera → green approval or red rejection (already used, cancelled, other event, forged) → live counter |
| 4 | **Moderation** (Admin) | Search/filter users → ban for 7/30 days or permanently (with undo) → banned user is signed out → unpublish or delete events → audit log of critical actions |

The bilingual **Gişe Asistan** (Turkish/English) from Project #2 now answers from live database data.

## 2. Installing and running

**Requirement:** [.NET 10 SDK](https://dotnet.microsoft.com/download) (macOS: `brew install --cask dotnet-sdk`, Windows: installer from the link). Nothing else needs to be installed — SQLite is embedded and NuGet packages are restored automatically.

```bash
dotnet run --project src/Gise.Web
```

Open **http://localhost:5102**. On the first start the application creates `src/Gise.Web/gise.db`, applies the database migration and inserts the demo data. Data you add is kept in this file and is still there after a restart.

- Open the solution `GiseWeb.slnx` in Visual Studio 2022 (17.13+), JetBrains Rider or VS Code to run it from an IDE.
- **Reset demo data:** stop the app and delete `src/Gise.Web/gise.db`.
- **Run the .NET tests:** `dotnet test` from the repository root. Integration tests use disposable SQLite databases.
- **Run the browser tests:** install Node.js, Google Chrome and Microsoft Edge. Run the following from the repository root. Playwright installs its Firefox and WebKit builds and starts its own loopback server with disposable data.

  ```bash
  npm ci --prefix tests/Gise.E2E
  npm run install:browsers --prefix tests/Gise.E2E
  npm test --prefix tests/Gise.E2E
  ```

- **Run the load test:** start Gişe Web locally, then run `node tests/Gise.E2E/load.mjs http://localhost:5102/api/events` from the repository root. The command fails if one of the 50 requests returns an error or takes at least 600 ms.

### Optional Gişe Asistan setup in VS Code

1. Open the solution folder containing this README. Copy `.env.example` to `.env` if the local file is missing.
2. In the root `.env` file paste the OpenRouter key immediately after `OPENROUTER_API_KEY=` on line 2. Save and restart with `dotnet run --project src/Gise.Web`. Keep the example empty. Never put keys in browser code, screenshots, commits or submission archives.
3. Open **Asistan** and try “Konserleri göster”, then “İkincisi nerede?”. A successful model selection is labeled **OpenRouter · Gişe**. **Yerel katalog** indicates the local fallback, including when the key is missing or the service is unavailable. Use **Yeni sohbet** to clear the conversation.

Development reads the root file at startup. An environment variable of the same name takes precedence. In production set it on the server through the hosting provider’s secret settings. Git and Docker ignore the local file. Use the supplied submission archive or explicitly exclude hidden credentials when packaging manually.

The server sends the current question, up to eight prior messages and public details for up to 60 live listings to OpenRouter. Do not enter personal details. The configured model is `nvidia/nemotron-3.5-lightning:free` with `openrouter/free` as fallback. The model selects a Gişe intent and event IDs. The application checks those IDs and builds responses from catalog data and help text. Only the user confirms a purchase. The browser retains up to 40 messages in session storage per account and tab. Automated tests simulate providers. Live OpenRouter checks also covered concert selection, a follow-up question and the organizer form.

In Gişe Asistan, try **Bana göre öner** as elifkaya. The server matches saved interests and booking tags locally, excludes owned and sold-out listings and shows up to three matches. Guests and users without matches see upcoming events and a prompt to choose a genre. Profile records are never sent to the model.

In **Oluştur**, enter an artist and venue, then click **AI ile Doldur**. A title alone also works. The server sends the title, artist, venue, selected category and age, along with allowed choices. The model can suggest a category when none was chosen. An age change requires organizer confirmation. The server checks both paragraphs, substitutes local wording for missing names or unsuitable prose, and renders admission guidance from policy codes. Review the editable copy, tags and venue policies before publishing. The organizer request uses JSON mode, 300 output tokens, temperature 0.3 and a 3.8-second timeout. Slow responses can trigger the local template. Verify generated content before publication.

### Render deployment

The Blueprint uses the root Dockerfile, branch `main` and health check `/api/events`. For an existing web service, open **Environment → Add Environment Variable** in Render, enter `OPENROUTER_API_KEY` and paste only its value. Select **Save, rebuild, and deploy**. A new Blueprint requests this value during creation. Keep the existing `Gise__TicketSecret` stable. Do not upload the local .env file. Test the chat and organizer form after deployment. The free web service uses ephemeral storage, so local SQLite and uploaded covers can disappear on restart, redeploy or idle spin-down.

### Database profiles and HTTPS

SQLite is automatic. For manual setup on an empty database only, run the SQL command in section 5 before starting the application. The first launch seeds an empty database. Do not import the script into an existing database.

For the proposal’s **row-level locking** requirement use PostgreSQL with Npgsql.EntityFrameworkCore.PostgreSQL 10.0.4. Create a dedicated empty database owned by the application role. Set the environment variable below in the same shell. EF creates the PostgreSQL schema from the model on first startup. SQLite migrations and database/schema.sql target SQLite only. Unset the variable to switch back.

```sh
createdb gise_final
export ConnectionStrings__Postgres='Host=localhost;Database=gise_final;Username=YOUR_ROLE;Password=YOUR_LOCAL_PASSWORD'
dotnet run --project src/Gise.Web
```

For a local **TLS 1.3** evaluation, install Node.js 22+ and OpenSSL 3 on PATH, then run `node tools/https.mjs` from the project root. Open **https://127.0.0.1:7291**. The launcher generates a temporary self-signed certificate, so the browser shows a local certificate warning. The TLS endpoint forwards to a private loopback application on port 5193. Stop with Ctrl+C. The launcher also honors the PostgreSQL variable. For deployment use a trusted certificate at a TLS 1.3 endpoint. Production Kestrel HTTPS requires a platform supporting TLS 1.3 and a configured certificate.

## 3. Configuration and dependencies

| Setting (`src/Gise.Web/appsettings.json`) | Purpose | Default |
| --- | --- | --- |
| `ConnectionStrings:Gise` | SQLite database file | `Data Source=gise.db;Default Timeout=30` |
| `Gise:TicketSecret` | Key used to sign ticket QR codes (HMAC-SHA256) | local demo value in Development; at least 32 characters required in Production |
| `OPENROUTER_API_KEY` | Server-only credential for chat and organizer copy | empty in the submission |
| `Gise:Ai:ApiKey` | Optional Anthropic API key for "AI ile Doldur" | empty → built-in template is used |
| `Gise:Ai:Model` | Model used when a key is set | `claude-haiku-5-5` |
| `Gise:ShowDemoCodes` | Show sample ticket codes on the check-in page outside development (used on the demo server) | `false` |
| `PORT` (environment variable) | Port to listen on when hosted (set by Render; the Docker image uses 8080) | — |

For the optional Anthropic alternative only, leave the OpenRouter key unset and set the `Gise__Ai__ApiKey` environment variable before starting the app. In Render, put the value in the service’s **Environment** settings. Keep the Production `Gise__TicketSecret` stable across restarts so previously issued QR codes keep working. The Render Blueprint provisions that secret when it creates the service. Camera access requires HTTPS or a loopback address and the browser’s permission.

| Dependency (NuGet) | Used for |
| --- | --- |
| ASP.NET Core MVC (.NET 10, part of the SDK) | Controllers, Razor views, cookie authentication, anti-forgery |
| Microsoft.EntityFrameworkCore.Sqlite 10.0.15 | Database access and migrations |
| Microsoft.EntityFrameworkCore.Design 10.0.15 | Migration tooling (`dotnet ef`) |
| BCrypt.Net-Next 4.2.0 | Password hashing |
| QRCoder 1.9.0 | QR codes on tickets |
| QuestPDF 2026.9.2 | Downloadable ticket PDFs (Community license for this educational project) |
| xUnit, Microsoft.AspNetCore.Mvc.Testing (tests only) | Unit and integration tests |

The frontend uses vanilla JavaScript, CSS and bundled jsQR 1.4.0 for browsers without a native QR detector. Its license is in wwwroot/lib/jsqr.

## 4. Sample data and demo credentials

Demo accounts (fictional people, password for all: `Gise2026!`). The sign-in page also has one-click buttons.

| Role | Login |
| --- | --- |
| Attendee | `elif.kaya@ornek.com` |
| Organizer (Sahne Kolektif) | `mert@sahnekolektif.com` |
| Admin | `zeynep@gise.app` |
| Banned attendee (shows the login refusal) | `can.demir@ornek.com` |

Seed data: 18 users, 15 events (13 upcoming, 2 past), 3 ticket tiers per event, confirmed orders with tickets and audit log entries — see `src/Gise.Web/Data/DbSeeder.cs`. Event dates are relative to the first start, so an old database may eventually contain only past events.

**Test cards** for the mock payment (nothing is charged): `4242 4242 4242 4242` is approved, `4000 0000 0000 0002` is declined. Use any future expiry (e.g. `08/29`) and any 3-digit CVC. The listed prices include a demo tax (10% by default, configurable through `Gise:DemoPayment:TaxRatePercent`). The calculation is stored with the order items in kuruş.

## 5. How the project requirements are met

**Frontend (JavaScript)** — `src/Gise.Web/wwwroot/js/`: one script per page plus `core.js` with shared code (fetch wrapper, form validator, toasts, bottom sheets, theme). Content is rendered from the database or loaded with `fetch`; every action shows success or error feedback, and empty states are shown when there is no data.

**Backend (C# / ASP.NET Core MVC)** — `Controllers/` handle pages and form posts, `Controllers/Api/` return JSON. Business logic lives in `Services/`: `TicketingService` (hold → pay → issue, refunds, check-in), `EventManagementService` (event create/update/delete), `EventQueryService` (catalog search), `CopywriterService` (AI copy). The frontend never decides prices, availability or permissions — the server does.

**Database and SQL** — SQLite through Entity Framework Core. Eight tables include `Users`, `Events`, `TicketTiers`, `Orders`, `OrderItems`, `Tickets`, `AuditLogs` and `Settings`, with foreign keys, unique indexes (username, e-mail, order and ticket codes) and a check constraint `0 <= Sold <= Capacity`.
- **Scripts to recreate the database:** the EF Core migration in `src/Gise.Web/Data/Migrations/` (applied automatically on start) and the equivalent SQL script [`database/schema.sql`](database/schema.sql) (`sqlite3 src/Gise.Web/gise.db < database/schema.sql`).
- **SQL operations:** everyday reads and writes use EF Core (which generates parameterized SQL); critical operations are written as explicit parameterized SQL, for example the atomic seat reservation `UPDATE TicketTiers SET Sold = Sold + @n WHERE Id = @id AND Sold + @n <= Capacity`, capacity changes during editing, cascading deletes, and the reporting queries with `JOIN … GROUP BY` (organizer sales, check-in counts, admin statistics).
- **CRUD on a principal entity:** events (and their ticket tiers) can be created, read, updated and deleted; tickets are created, read, updated (check-in) and cancelled.

**Asynchronous communication (Fetch API + JSON)**

| Endpoint | Used by |
| --- | --- |
| `GET /api/events?q=&category=&sort=&maxPrice=&from=&to=` | Keşfet search and filters, assistant |
| `GET /api/events/{id}` | Refreshing availability after a conflict |
| `POST /api/orders/hold` · `POST /api/orders/{code}/pay` · `DELETE /api/orders/{code}` | Checkout |
| `POST /api/tickets/{id}/cancel` | Refunds |
| `GET /api/account/username-available` · `PUT /api/account/{username,email,password,preferences}` | Registration, settings |
| `POST /api/organizer/copy` · `POST /api/organizer/events/{id}/status` · `DELETE /api/organizer/events/{id}` | AI copy, publish/unpublish, delete |
| `POST /api/organizer/checkin` · `GET /api/organizer/events/{id}/checkin-stats` | Door check-in |
| `GET /api/admin/users` · `POST /api/admin/users/{id}/ban` · `POST /api/admin/users/{id}/unban` | Admin |

**Validation** — rules are declared once on the view models (`ViewModels/ViewModels.cs`, DataAnnotations and `IValidatableObject`), checked in the browser from the generated `data-val-*` attributes, and always re-checked on the server. Examples: required fields, username pattern and uniqueness, password strength, Luhn card check and expiry, event at least 2 hours ahead, unique tier names, capacity not below tickets sold, cover file type/size/signature. Server rules cover attendee-only checkout, sold-out tiers, the six-ticket limit, event-specific refund windows, bans and ownership.

**Error handling** — business errors become RFC 7807 `application/problem+json` responses (400/401/402/403/404/409/410) or friendly pages; unexpected exceptions are logged and shown as a 500 page with a trace id; 404/403 pages are styled; the client adds a 12-second timeout, shows field errors next to inputs, and recovers from conflicts (refreshes availability, resets an expired hold). The AI copywriter times out after 3.8 seconds and falls back to a template.

**Security** — bcrypt password hashes, HTTP-only cookies, anti-forgery tokens on every state-changing request, role and ownership checks on the server, signed QR tickets, no full card numbers stored, upload checks, parameterized SQL.

**Code organization (MVC)**

```
GiseWeb.slnx
Dockerfile, render.yaml  Container image and Render deployment (optional)
database/schema.sql      SQL script that recreates the database
docs/Project5.md         Proposal walkthrough and verification
src/Gise.Web/
  Controllers/           MVC controllers (pages, form posts)
  Controllers/Api/       JSON API controllers
  Data/                  DbContext, migrations, seed data
  Models/                Entities
  Services/              Business logic
  ViewModels/            Form/request models with validation
  Views/                 Razor views and partials
  Infrastructure/        Auth cookie events, exception filter
  Helpers/               View helpers (icons, Turkish formatting)
  wwwroot/               css/, js/, img/
tests/Gise.Tests/        xUnit unit and integration tests
```

## 6. Contribution summary

| Member | Implemented |
| --- | --- |
| **Deniz Baran** — backend and database | ASP.NET Core MVC architecture and controllers; JSON API endpoints; services and business rules (ticket hold → payment → issue, refunds, check-in, event create/edit/delete, search, AI copywriter); authentication and role-based authorization; database design, EF Core migrations, SQL queries, seed data; error handling (ProblemDetails, status pages, logging) |
| **Alper Erol** — frontend | Razor views and layout adapted from the Project #2 design; JavaScript interactions (live search and filters, ticket selection and checkout sheet with countdown, event form with live preview and dynamic tiers, profile, settings, admin and check-in screens, camera QR scanning, assistant); fetch-based communication with the API; responsive and dark-mode styling |
| **Emre Kendirci** — testing and checks | Input validation rules on client and server; automated xUnit tests (purchase rules, concurrent overbooking, hold expiry, refunds, check-in, validation, API errors) and end-to-end browser checks of all workflows; bug reporting and verification; documentation and README |
