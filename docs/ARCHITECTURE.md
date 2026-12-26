# Slotwise: architecture and current state

## Parts

| Path | Content |
| --- | --- |
| `apps/web` | Next.js 16 (App Router), React 19, Tailwind 4. Marketing site, booking pages, dashboard. Talks to the API only over HTTP on the same origin (`/api`). |
| `apps/api` | NestJS 12, `pg` with plain SQL, Zod validation, OpenAPI at `/api/docs`. |
| `apps/api/migrations` | SQL migrations, applied in name order by `src/migrate.ts`. |
| `docker-compose.prod.yml`, `deploy/` | PostgreSQL 19, migration step, API, web, Caddy. |

## Tenant isolation

Every tenant-owned row has `tenant_id`. Request handlers run through `inTenant`, a transaction as the
`slotwise_app` role with `app.tenant_id` set; row-level security hides all other tenants. Composite
foreign keys stop a row from referring to another tenant's staff, services, locations or customers.
`sys` uses the `slotwise_system` role, which crosses tenants. It is limited to sign-up, sign-in, token
lookup, team management, billing and webhooks, platform pages and background jobs.

## Double booking

1. `appointments_no_overlap`, an exclusion constraint on staff and the buffered time range, rejects any
   overlap among non-cancelled appointments whatever the writer.
2. Booking locks the candidate staff rows, so requests for one person (and time off) take turns.
   "Anyone available" tries each free person inside a savepoint.
3. Plans with a monthly booking limit also take a per-tenant advisory lock.
4. An idempotency key makes a retried online booking return the first result.

Buffers are stored per appointment (`block_start`, `block_end`), so changing a service does not move
existing bookings. Times are `timestamptz`; working hours are minutes of the day in the location's zone.

## Roles

| Role | Access |
| --- | --- |
| Customer | No account. A secret link per appointment; an emailed link lists their appointments. |
| Staff | Own calendar, own clients, own time off; hours are read-only. |
| Administrator | Everything except subscription and sign-in access. |
| Owner | Everything in the workspace. |
| Platform administrator | List and suspend businesses (`/platform`). |

Demo accounts are flagged in the database, have no password and can only be entered while
`DEMO_MODE=true`. They cannot invite people or change passwords, the demo platform administrator is
read-only, demo businesses never call Stripe and their messages are never sent.

## Sessions and abuse protection

Random session token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS), stored hashed,
valid seven days. Passwords use scrypt. Writes require the `x-slotwise` header. Rate limits are per
client address and held in process memory.

## Background work and live updates

Every minute one API instance (advisory lock) completes finished visits, drops unconfirmed requests,
expires trials, renews simulated subscriptions, cleans tokens, rebuilds demo data once a day and sends
queued mail from the `outbox` table. Calendars refresh through server-sent events fed by PostgreSQL
`LISTEN/NOTIFY`. There is no Redis or queue service.

## Browser demo

`apps/web/demo` builds the same pages and API controllers into a static site: a History API router replaces
Next, a small stand-in replaces the NestJS decorators, and PGlite replaces the PostgreSQL server (same
migration and row-level security). Built from `apps/web/vite.demo.config.ts`; a new decorator or Node module
used by the API needs a matching stand-in in `apps/web/demo/backend`, which `pnpm e2e:demo` catches.

## Billing

Plans and limits live in `src/plans.ts`. With demo billing, choosing a plan records a paid invoice and
the page offers lifecycle simulation. With Stripe, Checkout starts a subscription, signed webhooks
(applied once per event id) drive status and invoices, and the billing portal manages cards. The Stripe
path is covered by webhook tests only; it has not been run against a Stripe account.

## Known limits

- One membership per invited email: an existing account cannot be invited to a second workspace.
- No email verification at sign-up, so anyone can register with any address.
- Rate limits are counted per API instance; running several needs a shared store.
- Appointment messages cover confirmation, move and cancellation; there are no timed reminders.
- Times entered by the team that fall in the skipped hour of a clock change move forward one hour.
- A location's time zone should not change once it has bookings.
- Bookings and moves made by the team are not checked against opening hours or time off.
