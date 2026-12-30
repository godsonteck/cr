# CR Cosmetics and Essential

A Vite + React storefront for beauty and grocery essentials with a secure admin backend, PostgreSQL persistence via Drizzle, and Vercel Serverless APIs.

## Features

- Product storefront with category and search-driven browsing
- Customer auth and order checkout flow
- Admin portal with inventory, orders, settings, and product management
- Secure JWT authentication and admin route protection
- Transactional order creation with stock validation
- Resend email delivery: automatic order/welcome emails plus an admin Customer Emails center for announcements, direct messages, and scheduled or recurring campaigns
- Vercel-friendly API layer and sitemap generation

## Stack

- React 19 + Vite
- TypeScript
- Tailwind CSS v4
- Drizzle ORM
- Supabase Postgres + Storage
- Vercel Serverless Functions
- bcryptjs + jsonwebtoken

## Prerequisites

- Node.js 20+
- npm
- A Supabase project with Postgres and a public `product-media` Storage bucket
- A Vercel project (optional for deployment)

## Local setup

1. Install dependencies:

   npm install

2. Copy the environment template:

   cp .env.example .env.local

3. Fill in the required values in `.env.local`:

   - DATABASE_URL
   - JWT_SECRET
   - CRON_SECRET (random secret used to authenticate Vercel Cron)
   - ADMIN_EMAIL
   - ADMIN_INITIAL_PIN
   - APP_URL (for local or production URLs)
   - GOOGLE_CLIENT_ID (server-side Google OAuth client ID)
   - VITE_GOOGLE_CLIENT_ID (the same Google OAuth client ID exposed to the Vite frontend)
   - PAYSTACK_SECRET_KEY (server-side Paystack secret key)
   - VITE_PAYSTACK_PUBLIC_KEY (Paystack public key exposed to the Vite frontend)

4. Review the payment-reference duplicate preflight, then apply the additive schema migrations to your database:

   npm run db:push

5. Seed the catalog and admin data:

   npm run db:seed

6. Start the app locally:

   npm run dev

The app should run on http://localhost:3000.

## Admin login

After the seed step, the admin account is created from the `ADMIN_INITIAL_PIN` environment variable. Use the seeded email and the same pin to sign in through the admin portal.

## Google customer sign-in

1. In Google Cloud Console, create an OAuth 2.0 Client ID with application type **Web application**.
2. Add `http://localhost:3000` and your Vercel production URL to **Authorized JavaScript origins**. Add any custom production domain too.
3. Set both `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` to that client ID. `GOOGLE_CLIENT_ID` is used by the Vercel API to verify Google credentials; `VITE_GOOGLE_CLIENT_ID` renders the Google button in the browser.
4. Run `npm run db:push` and redeploy Vercel after setting the variables. Do not run `drizzle-kit push` directly against production.

Google customers are created or matched by their verified Google email in Supabase Postgres and receive the same JWT session as password-based customers. A Google account starts with an empty phone field so it can be completed later from the customer profile.

## Paystack checkout

Paystack is the only online payment option at checkout. It opens Paystack's hosted checkout for card and supported mobile-money channels, verifies the transaction server-side, and creates the order only after the transaction is confirmed as successful. Set `PAYSTACK_SECRET_KEY` in the Vercel server environment and `VITE_PAYSTACK_PUBLIC_KEY` in the Vite environment if client-side Paystack features are added later. Never expose `PAYSTACK_SECRET_KEY` in frontend code.

### Paystack webhook

Configure this URL in the Paystack Dashboard under **Settings → API Keys & Webhooks**:

`https://your-production-domain.com/api/paystack-webhook`

The endpoint accepts `charge.success` events, validates the `x-paystack-signature` HMAC with `PAYSTACK_SECRET_KEY`, checks the GHS amount against the matching order, and safely ignores duplicate events. The order must already contain the Paystack transaction reference in `paymentReference`.

Vercel Cron runs `/api/orders?action=reconcile` once daily at midnight UTC. Set `CRON_SECRET` in the production Vercel environment; the route verifies stale orders directly with Paystack and releases reservations only for confirmed failed, abandoned, or not-found transactions. A second daily cron runs `/api/emails?action=run-scheduled` at 01:00 UTC to send due scheduled campaigns; it uses the same `CRON_SECRET`.

## Customer emails with Resend

Emails are sent through [Resend](https://resend.com) using its REST API (no extra npm package). Configure these environment variables in `.env.local` and in your Vercel project:

| Variable | Required | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | Yes | Resend API key with **sending access** (`re_…`). A send-only key is enough. |
| `EMAIL_FROM` | Yes | Sender shown to customers, e.g. `CR Cosmetics <orders@your-verified-domain.com>`. |
| `STORE_NOTIFICATION_EMAIL` | Recommended | Inbox that receives new-order alerts and optional campaign copies. Defaults to the address in `EMAIL_FROM`. |
| `EMAIL_REPLY_TO` | Optional | Reply-to address for customer emails when it differs from `EMAIL_FROM`. |
| `EMAIL_UNSUBSCRIBE_SECRET` | Optional | Signs unsubscribe links. Defaults to `JWT_SECRET`. |
| `EMAIL_MONTHLY_SEND_LIMIT` | Optional | Monthly guard for campaigns, default `2500`. All emails successfully sent in the calendar month (UTC) count, including transactional emails and store copies. Keep this below your Resend plan's monthly quota. |
| `PUBLIC_SITE_URL` or `APP_URL` | Recommended | Store URL used for tracking buttons, product links, password reset links and unsubscribe links. |

### Resend setup

1. Create a Resend account and add your sending domain under **Domains**, then add the DNS records Resend shows until the domain is verified.
2. Create an API key with sending access and set `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to an address on the verified domain.
4. Run `npm run db:push` to create the email center and `password_reset_tokens` tables, then redeploy.

> **Testing note:** Resend's shared test sender `onboarding@resend.dev` only delivers to the Resend account owner's address. Order emails and campaigns to real customers require a verified domain. Without `RESEND_API_KEY`/`EMAIL_FROM`, email sending is skipped cleanly and orders still work.

### Automatic emails

- **Order received** — sent to the customer (with items, totals, delivery details and a tracking button) and a new-order alert to `STORE_NOTIFICATION_EMAIL` when an order is placed or a Paystack payment is confirmed.
- **Order status updates** — sent whenever an admin changes an order's status, including delivery ETA, rider name/phone/arrival time and a tracking link.
- **Welcome email** — sent once when a customer creates an account with email/password or signs in with Google for the first time.
- **Password reset** — clicking **Forgot password?** on the sign-in page emails a branded, single-use reset link that expires after 60 minutes. Only a SHA-256 hash of the token is stored. Used and expired links are rejected, older links for the same account are invalidated, and the request always returns a generic response so email addresses cannot be enumerated.

All transactional emails use the branded store layout. Order emails are always sent, even to customers who unsubscribed from promotional updates.

### Admin Customer Emails center

Open **Admin → Customer Emails** (`/admin?tab=emails`, available to Super Admins and Store Managers):

- Compose an announcement, promotion or update for **All customers**, **Registered accounts**, **Customers who ordered**, **Guest buyers** or **Wholesale accounts**. `{{first_name}}` and `{{name}}` are personalized per recipient.
- Preview the email on desktop or mobile, send a `[Test]` copy to yourself, and optionally send a copy to the store inbox.
- Send the campaign with a confirmation step. Messages are batched through Resend (100 per request, up to 1,000 recipients per send) and every delivery is recorded in the **Delivery log**.
- **Schedule campaigns** for a future date with optional **weekly** or **monthly** repeat. Vercel Cron checks `/api/emails?action=run-scheduled` once a day at 01:00 UTC; only due campaigns are processed, and when none are due the check exits after one database query. Scheduled times use the admin's browser timezone when entered, are stored in UTC, and send on the first daily run after the chosen time. Pause, resume or cancel scheduled/recurring campaigns from the campaign list.
- **Monthly send guard**: campaigns (scheduled and immediate) will not send if they would push the month's successful sends past `EMAIL_MONTHLY_SEND_LIMIT` (default `2,500`, calendar month in UTC). The current usage is shown in the Email Center footer and in `/api/emails?action=status`.
- Unsubscribed addresses are stored in `email_suppressions` and automatically excluded from campaigns. Every campaign email includes a signed unsubscribe link handled publicly at `/api/emails?action=unsubscribe&token=…`.
- Send an individual email from **Customers → Email** (or a customer's detail drawer) and from the order drawer's **Email customer** action. Direct emails use the same branded layout and are logged.

## Useful scripts

- `npm run build` — TypeScript check and production build
- `npm run lint` — strict TypeScript validation
- `npm run test:payments` — payment lifecycle integration tests; requires `PAYMENT_TEST_DATABASE_URL` pointing to a dedicated migrated test database with `test` in its hostname/database name, or `application_name=payment-lifecycle-test`. Paystack requests are mocked and a test key is generated in-process.
- `npm run test:email` — unit tests for the Resend client, templates, batch sending and unsubscribe tokens (Resend requests are mocked; no real emails are sent).
- `npm run test:security` — unit tests for the HTML sanitizer and sensitive-setting key rules.
- `npm run db:generate` — generate Drizzle migrations
- `npm run db:push` — apply the idempotent, non-destructive schema migration
- `npm run db:seed` — populate products, settings, promo codes, and admin session
- `npm run sitemap:generate` — generate the public sitemap.xml file locally
- `npm run pos:desktop:build` — build a Windows installer only after a valid code-signing certificate is configured

## Windows installer signing and Smart App Control

Windows Smart App Control will block unsigned `.exe` installers even when the application itself works correctly. To avoid that, the desktop build must be signed with a legitimate code-signing certificate before distribution.

### Required setup

1. Purchase or obtain a valid Windows code-signing certificate (`.pfx` or `.p12` file).
2. Set the certificate path and password in your environment before running the installer build:

   PowerShell:

   ```powershell
   $env:CSC_LINK = "C:\Certificates\CRCosmetics.pfx"
   $env:CSC_KEY_PASSWORD = "your-certificate-password"
   npm run pos:desktop:build
   ```

   Or on a CI machine:

   ```bash
   CSC_LINK="/path/to/CRCosmetics.pfx"
   CSC_KEY_PASSWORD="your-certificate-password"
   npm run pos:desktop:build
   ```

3. The repo build script now refuses to continue if the certificate variables are missing, so the app does not ship as an unsigned installer.

> Without a valid signature, the installer will continue to trigger Smart App Control trust warnings on Windows.

## Vercel deployment

1. Import the repository into Vercel.
2. Add production secrets and production `DATABASE_URL` only to the Production environment. Do not reuse production database credentials or the live Paystack secret in Preview or Development.
3. Set Preview and Development `DATABASE_URL` values to isolated non-production databases, and use Paystack test keys there.
4. Set `CRON_SECRET` in Production and `PAYSTACK_SECRET_KEY` to the live key in Production only.
5. Set `APP_URL` to your production domain such as `https://your-app.vercel.app`.
6. Set `RESEND_API_KEY`, `EMAIL_FROM` (on a domain verified in Resend) and `STORE_NOTIFICATION_EMAIL` for production email delivery. Run `npm run db:push` before deploying so the email tables exist.
7. Use the Supabase transaction pooler connection string for each environment's `DATABASE_URL`. Keep `prepare: false` enabled for Supabase's PgBouncer pooler.
8. Remove any existing Preview/Development values that point to Production, then redeploy.

Before applying the payment reference migration, check for duplicate non-null `orders.payment_reference` values and resolve any duplicates manually. The migration deliberately fails without modifying existing rows if duplicates are present. Take a database backup before applying either payment lifecycle migration.

The project includes a Vercel rewrite for `/sitemap.xml` to the API route `/api/sitemap`.

## Security notes

- JWT secrets must be set in production and should be long random values.
- Admin and customer routes enforce auth checks on the server side.
- **HttpOnly cookie sessions:** customer sessions (`cr_session`) and admin sessions (`cr_admin_session`) are stored in `HttpOnly; SameSite=Lax; Path=/` cookies (`Secure` on HTTPS/production), never in `localStorage`. Customer sessions last 7 days and admin sessions 12 hours. The browser client sends an `X-Auth-Scope: admin|customer|none` header so the two cookies never stand in for each other on a shared browser, and legacy `auth_token`/`admin_auth_token` keys are purged on load. `Authorization: Bearer` is still accepted for API clients and tests. Cookie-authenticated state-changing requests must be same-origin (`Sec-Fetch-Site`/`Origin`/`Referer` check), and logout/password reset clear the relevant cookies. Because cookies are same-origin, the Vercel frontend and API must stay on the same host; Electron POS uses the live `/pos` origin.
- Order creation is performed within a transaction to prevent stock oversells.
- Sensitive environment values should never be committed to the repository. `setup-vercel-env.sh` takes `GOOGLE_CLIENT_ID` and `DATABASE_URL` from the environment and has no hardcoded project, org, or OAuth client IDs.
- `npm run dev` binds Vite to `127.0.0.1` by default rather than exposing the dev server on the local network.
- Sensitive settings are hidden from the public `/api/settings` response, while ordinary keys such as `standardShippingFee` stay public (previously they were misclassified because "shipping" contains the letters "pin").
- Rich variation descriptions are sanitized on the server and again in the admin editor before being rendered.
- Admin PINs must be at least 8 characters for new accounts and PIN changes. Legacy shorter PINs can still sign in until changed.
- `npm audit --omit=dev` reports zero production vulnerabilities. Remaining audit advisories are in dev-only Electron/build tooling and do not ship in the web bundle.

### Accepted residual risks

- **Legacy admin PINs:** existing administrator accounts with shorter PINs are intentionally left untouched so current staff are not locked out; new PINs and PIN changes require 8+ characters.
- **Public promo codes:** the public `/api/promo-codes` response intentionally lists active, non-expired codes (without usage counts) so shoppers can see available offers. This is a product decision, not a data leak.
- **Registration 409:** registering an existing email returns `409` to guide the user to sign in. The endpoint is aggressively rate-limited (3 per email/phone per hour, 10 per IP, 100 global). Removing the remaining enumeration signal requires an email-verification flow and is deferred.

### Rate limiting

Security-sensitive limits are stored in the `rate_limits` table (Postgres), so they apply across all Vercel instances and all source IPs:

| Action | Target limits | Per-IP / endpoint caps |
| --- | --- | --- |
| Forgot password | 3 per email per hour | 10 per IP per hour, 300 per hour overall |
| Customer login | 10 per email per 15 min | 20 per IP, 600 overall per 15 min |
| Admin login | 8 per admin email per 15 min | 10 per IP, 300 overall per 15 min |
| Reset password | 10 per reset token per 15 min | 20 per IP, 300 overall per 15 min |
| Registration | 3 per email and 3 per phone per hour | 10 per IP, 100 overall per hour |
| Password change | 5 per account per 15 min | 10 per IP, 200 overall per 15 min |
| Reviews | 2 per product and 5 per account per hour | 10 per IP, 100 overall per hour |
| Checkout prepare | 5 per email/phone/account per 15 min | 20 per IP, 60 overall per 15 min |
| WhatsApp order | 5 per email and 5 per phone per hour | 10 per IP, 100 overall per hour |
| Guest tracking | 20 per order per hour | 30 per IP, 1000 overall per hour |

Limits are consumed before account existence checks, so `429` responses never reveal whether an email or phone number is registered. `Retry-After` is set on every rate-limited response.

## Project structure

- `api/` — Vercel serverless API endpoints
- `src/` — app frontend and shared logic
- `scripts/` — database migration and seed scripts
- `public/` — static assets and robots.txt
- `drizzle/` — generated schema metadata

## Notes

The storefront and admin UI are designed to work with the current database schema and secure API layer. If you add new data models, regenerate and apply migrations before deployment.
