# Slotwise

[![CI](https://github.com/hosseinbanaei/slotwise-booking/actions/workflows/ci.yml/badge.svg)](https://github.com/hosseinbanaei/slotwise-booking/actions/workflows/ci.yml)

Multi-tenant appointment booking for clinics, salons and studios: public booking pages, a team calendar,
roles, subscriptions (simulated or Stripe test mode) and a guided demo.

Live demo: <https://slotwise.banaei.dev> (browser only; see [Browser demo](#browser-demo)). Choose a demo role on the sign-in page.

![Owner dashboard](docs/screenshots/today.webp)

![Day calendar](docs/screenshots/calendar.webp)

![Bookings](docs/screenshots/bookings.webp)

## Run it locally

Needs Node 26, pnpm 12 and Docker.

```sh
cp .env.example .env
pnpm install
pnpm db:up        # PostgreSQL 19 on 127.0.0.1:5433
pnpm db:migrate
pnpm db:seed      # three demo businesses
pnpm dev          # web on http://localhost:3100, API on :4000
```

`pnpm dev` compiles the API once at start; restart it after changing API code.

A local database volume created by PostgreSQL 17 does not start on 19. To rebuild it from the seed data,
run `docker compose down -v` (this deletes the local database) and repeat the steps above.

- Demo access: <http://localhost:3100/demo> (owner, administrator, staff, platform administrator)
- Customer booking page: <http://localhost:3100/b/marigold-salon>
- API reference: <http://localhost:3100/api/docs>

## Browser demo

<https://slotwise.banaei.dev> is a static build with no server: the same pages and API code, with
PostgreSQL (PGlite, WebAssembly) running in a web worker. Each visitor gets a private copy stored in
their browser, rebuilt daily and by "Reset demo". The demo accounts are on the sign-in page. Mail and
payments are simulated, rate limits do not apply, and calendars do not update live between tabs.

```sh
pnpm build:demo && pnpm e2e:demo      # static site in apps/web/out
```

## Checks

```sh
pnpm typecheck
pnpm test                       # API unit and integration tests, on a separate slotwise_test database
pnpm build && pnpm e2e          # browser journeys, on a separate slotwise_e2e database
```

The first `pnpm e2e` on a machine needs `pnpm exec playwright install chromium`.

GitHub Actions runs the same checks, builds both images and scans for secrets on every push.

## More

- [Architecture and current state](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
