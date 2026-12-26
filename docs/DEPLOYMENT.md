# Deployment

## Requirements

- A Linux host with Docker and Compose, about 2 GB RAM, ports 80 and 443 open.
- A DNS record for the subdomain pointing to the host.
- A persistent host: the API is a long-running process with a database. Static or PHP shared hosting
  cannot run it.

## Credentials

| Needed for | What |
| --- | --- |
| Always | Three database passwords you generate |
| Sending email | An SMTP URL and a sender address |
| Stripe test billing | Test-mode secret key, webhook signing secret, three recurring price ids (19, 49 and 99 USD a month, matching `src/plans.ts`) |

The demo needs none of the last two.

## Steps

```sh
cp deploy/production.env.example .env.production   # then fill it in
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build --wait
```

Caddy obtains the TLS certificate. Migrations run before the API starts. With `DEMO_MODE=true` the demo
data is created on first start.

Platform administrator (once, password of 14 or more characters; read it without leaving it in history):

```sh
read -rs PLATFORM_ADMIN_PASSWORD && export PLATFORM_ADMIN_PASSWORD
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm \
  -e PLATFORM_ADMIN_EMAIL=you@example.com -e PLATFORM_ADMIN_PASSWORD api node dist/src/seed.js
```

## Stripe

Set `BILLING_MODE=stripe` and the Stripe variables. Add a webhook to
`https://<domain>/api/billing/webhook` for `checkout.session.completed`,
`customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
`invoice.paid` and `invoice.payment_failed`. Enable the customer portal in the Stripe dashboard. Live
keys are rejected on purpose.

With `BILLING_MODE=demo` on a public server, every business that signs up can pick any plan for free.

## Behind an existing reverse proxy

Remove the `proxy` service and publish `api` and `web` on local ports. Route `/api/` to the API without
response buffering and everything else to the web app. Set `TRUST_PROXY` to the number of proxies.

## Operations

- Health: `/api/health/live`, `/api/health/ready`.
- Logs: JSON on stdout, one line per request with `requestId`, also returned as `x-request-id`.
- Backup: `docker compose ... exec db pg_dump -U slotwise slotwise > backup.sql`. Test restores.
- Update: pull the code and repeat the `up` command. Take a backup first.
- A PostgreSQL major upgrade cannot reuse the old volume. Dump with the old version, remove the database
  volume, start the new version and restore the dump.
