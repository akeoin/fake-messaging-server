# Tingg

**Fake SMS, email, and WhatsApp receivers** for local development and staging — with a live inbox UI.

Point your message service at Tingg instead of real providers. Messages land in a shared inbox protected by **TOTP** (Authenticator app) and cookie JWTs.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)

<p align="center">
  <img src="docs/screenshots/login.png" alt="Tingg login — Authenticator code" width="720" />
</p>
<p align="center">
  <img src="docs/screenshots/inbox.png" alt="Tingg live inbox — email and WhatsApp" width="720" />
</p>

---

## Ports

One process (or one Docker image) opens all of these:

| Port | Service | Notes |
|------|---------|--------|
| `2775` | **SMPP** | SMS |
| `2525` | **SMTP** | Email (no STARTTLS, max 25 MB per email; login required once SMTP logins are configured) |
| `9090` | **HTTP** | Inbox UI · REST API · WhatsApp catcher · SSE |

Local UI hot-reload uses Vite on `5173` (proxies API → `9090`). In Docker, the UI is served from `9090`.

---

## Requirements

- Node.js **18+**
- Docker (optional, recommended for deploy)

---

## Quick start

### Local

```bash
git clone https://github.com/akeoin/fake-messaging-server.git
cd fake-messaging-server

cp .env.example .env
# Set JWT_SECRET and LOGIN_SECRET (see Auth below)

npm install
npm run qr          # QR / otpauth URL → scan with Authenticator
npm start           # :2775 :2525 :9090
npm run seed        # optional: sample email / SMS / WhatsApp per environment
npm run build:ui    # serve inbox from :9090
# or: npm run dev:ui   → http://localhost:5173
```

Open the inbox → enter the **6-digit** Authenticator code → messages stream in live (SSE).

### Docker (single image)

```bash
cp .env.example .env
# Required: JWT_SECRET, LOGIN_SECRET
# Behind HTTPS also set:
#   PUBLIC_URL=https://tingg.example.com
#   COOKIE_SECURE=true
#   CORS_ORIGINS=https://tingg.example.com
#   DOMAIN=tingg.example.com

docker compose up --build -d

curl -s http://127.0.0.1:9090/health
docker compose run --rm tingg node scripts/print-qr.js
docker compose logs -f tingg
```

| Check | Command |
|-------|---------|
| Container status | `docker compose ps` |
| Health | `curl -s http://127.0.0.1:9090/health` |
| Logs | `docker compose logs -f tingg` |

Published ports: **9090** (HTTP/UI), **2525** (SMTP), **2775** (SMPP).

---

## Authentication (TOTP)

All inbox users share **one** Authenticator key, and that key **rotates every 15 days**
(`TOTP_ROTATION_DAYS`, whole days, at least 4).

`LOGIN_SECRET` is a master secret that nobody scans. Each period's key is derived from it
(HMAC-SHA256 of the period length and number), so rotation needs no storage, survives restarts,
and is identical across instances.

| | |
|---|---|
| Switch time | **00:00 UTC** every `TOTP_ROTATION_DAYS` days, counted from Monday 1970-01-05 (14 keeps every switch on a Monday) |
| Old keys | Stop working **at the switch**: the previous QR is rejected from that moment |
| Sessions | Tied to the key used to sign in; they end at the switch too (refresh can't extend them) |
| Next key | Posted to Teams 3 days before the switch (below), or someone with server access runs `npm run qr` and shares it |
| Changing the period | Starts new keys at once: everyone re-enrolls and signs in again |

### 1. Generate secrets

```bash
# JWT signing key — any long random string
openssl rand -hex 32

# TOTP secret (Base32)
node -e "console.log(require('speakeasy').generateSecret({length:20}).base32)"
```

Put them in `.env`:

```env
JWT_SECRET=...
LOGIN_SECRET=...
```

### 2. Enroll Authenticator

```bash
npm run qr
# Docker: docker compose run --rm tingg node scripts/print-qr.js
```

Prints the current and next key with their dates (QR, `otpauth://…` URL and manual-entry
key). Share the next one with the team before it starts; they scan it into Google Authenticator, 1Password,
Authy, etc.

To share it automatically, create a Teams Workflows webhook (in the channel: **⋯ → Workflows →
Send webhook alerts to a channel**) and set its URL as `QR_TEAMS_WEBHOOK_URL`. The server then
posts both keys (QR images + manual-entry keys) at **09:00 UTC, 3 days before each switch**; `npm run qr:post`
posts them right away. Use a private channel: anyone who can read it can log in. The timer runs
inside the server, so a post is missed if it is down at that moment, and every replica posts.

Entries are labelled with their start date, e.g. `Tingg: devs 2026-12-07` (`TOTP_ISSUER` /
`TOTP_LABEL`). Delete old ones once they expire.

### 3. Login

1. UI prompts for a 6-digit code  
2. `POST /auth/login` with `{ "code": "123456" }`  
3. Server verifies TOTP against the current key only (`TOTP_WINDOW`, default ±1 × 30s)  
4. Sets **httpOnly** cookies: `access_token` (1h), `refresh_token` (7d, capped by the key's expiry)

Protected routes accept the access cookie **or** `Authorization: Bearer <access_token>`.

Guessing protection: 20 login attempts/min per IP, plus **50 failed logins per 15 min across all
clients** (the code is shared, and `X-Forwarded-For` can be forged if port 9090 is reached
without the proxy — docker-compose binds it to localhost for that reason). Tokens never outlive
their key: they expire at the next switch at the latest. The server refuses to start with
the `.env.example` placeholders, a previously published `LOGIN_SECRET`, or a `JWT_SECRET`
shorter than 32 characters.

---

## HTTP API

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | — | Liveness |
| `POST` | `/auth/login` | TOTP body | Login |
| `POST` | `/auth/refresh` | Refresh cookie | Rotate tokens |
| `POST` | `/auth/logout` | — | Clear cookies |
| `GET` | `/auth/me` | Access | Session check |
| `GET` | `/environments` | Access | Environment names for the filter |
| `GET` | `/messages` | Access | List inbox (`?env=dev1` filters by environment) |
| `GET` | `/messages/:id` | Access | One message |
| `GET` | `/messages/:id/raw` | Access | Email source as plain text (Raw tab, `.eml` download) |
| `GET` | `/messages/:id/attachments/:index` | Access | Download one attachment (`meta.attachments[index]`) |
| `DELETE` | `/messages` | Access | Delete what the `GET /messages` filters match (`?env=dev1` clears dev1); no filter clears the inbox. Returns `{ deleted }` |
| `DELETE` | `/messages/:id` | Access | Delete one message |
| `GET` | `/settings/smpp` | Access | SMPP realism settings |
| `PUT` | `/settings/smpp` | Access | Change them, for every client until restart |
| `GET` | `/events/messages` | Access | SSE live push |
| `POST` | `/whatsapp/send` | — | WhatsApp catcher |

Live updates: `GET /events/messages` (SSE). The UI uses `EventSource` with credentials — no polling.

Security: **Helmet** headers, `trust proxy` for Traefik/Coolify, rate limit **300/min** global and **20/min** on `/auth/login`.

The catchers are guarded too, so one client can't take Tingg down or guess its passwords:

| Catcher | Guard |
|---------|-------|
| SMTP | no connection cap (bulk sends open one per recipient); a connection that hasn't logged in within 10 s is closed; after 10 failed logins an IP is refused for 15 min, including on connections already open |
| SMPP | 10 open connections per IP (200 total); a connection that doesn't bind in 10 s is closed; after 10 failed binds an IP is refused for 15 min |
| WhatsApp | needs `WHATSAPP_API_KEY` (`api-key` header or `Authorization: Bearer`); 3000 requests/min per IP, wrong keys included |

"Per IP" means per IPv4 address or per IPv6 /64. Clients that share an outbound IP (several
dev environments behind one NAT, or a TCP proxy in front of Tingg) share these limits: 10 wrong
passwords from one of them lock all of them out for 15 minutes.

With `NODE_ENV=production` Tingg refuses to start while any catcher is open: `SMPP_PASSWORD` left at
`test`, no SMTP login, or no `WHATSAPP_API_KEY`. Outside production it prints a warning instead.

---

### Email view

Email HTML renders in a sandboxed frame: the email's own styles show, scripts never run and
links open in a new tab. Attachments are listed with their size and always download as files.
Inline `cid:` images show inside the HTML.

Everything is kept in memory: at most `MAX_MESSAGES` messages and `STORE_MAX_MB` (default 300)
of bodies, raw sources and attachments. Past either limit the oldest messages are dropped.

## Point clients at Tingg

### SMS (SMPP)

| Setting | Value |
|---------|--------|
| Host | Docker host / service name |
| Port | `2775` |
| `system_id` | `SMPP_SYSTEM_ID` (default `test`) |
| Password | `SMPP_PASSWORD` (default `test`) |

Long SMS sent as concatenated parts (UDH) are joined into one inbox message, as a phone shows
them; parts still missing after 60 s are stored as they are, marked incomplete. Text in the
`message_payload` TLV is accepted too.

#### Realism mode

By default Tingg accepts any `submit_sm` with a recipient and text. Turn on **SMPP realism** in
the inbox header (the gauge icon) and it answers like a real SMSC, so client bugs show up in dev
instead of production. The setting is for the whole server, so every client of this instance
gets it, and it lives in memory: a restart turns it off. API: `GET` / `PUT /settings/smpp`
(`{ "enabled": true, "maxTps": 30, "undeliverable": ["254700000001"] }`).

| Check | Answer |
|-------|--------|
| Recipient not 6–15 digits (optional `+`) | `ESME_RINVDSTADR` |
| Sender ID: TON 5 over 11 characters, or other TON not a number | `ESME_RINVSRCADR` |
| Over one SMS: 160 GSM 7-bit characters (`€^{}[]~\|` count twice) or 140 bytes otherwise (70 UCS-2 characters), UDH included | `ESME_RINVMSGLEN` |
| More than the TPS limit (0 = none) in one second per login, rejected submits included | `ESME_RTHROTTLED` |

It also sends **delivery receipts** (`deliver_sm`, standard `id:… stat:DELIVRD err:000` text,
`receipted_message_id`) 1 s later, but only when `registered_delivery` asks for one, and only to a
session of the same login bound as transceiver or receiver; with none bound the receipt is dropped.
Numbers listed as undeliverable get `stat:UNDELIV err:001` instead.

### Email (SMTP)

| Setting | Value |
|---------|--------|
| Host | Docker host / service name |
| Port | `2525` |
| Auth | `SMTP_USERNAME` / `SMTP_PASSWORD` or an environment `smtp` login (required in production) |
| TLS | Off (`STARTTLS` disabled) |

### WhatsApp

| Setting | Value |
|---------|--------|
| URL | `https://<tingg-domain>/whatsapp/send` (through Traefik; compose keeps port 9090 on localhost) |
| Auth | `api-key: <WHATSAPP_API_KEY>` header, or `Authorization: Bearer <WHATSAPP_API_KEY>` |

For message-service (Brevo provider):

| message-service setting | Value |
|---------|--------|
| `BREVO_WHATSAPP_API_URL` | `https://<tingg-domain>/whatsapp/send` |
| `BREVO_WHATSAPP_API_KEY` (stored as the Brevo credential's `apiKey`) | The same value as Tingg's `WHATSAPP_API_KEY` |
| `BREVO_WHATSAPP_SENDER_NUMBER` | The environment's `whatsapp` number in `ENVIRONMENTS`, so its messages land in that environment |

Generate a key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
and keep it out of the repo.

```bash
curl -s -X POST http://localhost:9090/whatsapp/send \
  -H 'Content-Type: application/json' \
  -H "api-key: $WHATSAPP_API_KEY" \
  -d '{"to":"+254700000000","body":"hello from test"}'
```

Also accepts `POST /whatsapp` and `POST /v1/whatsapp/send`. Brevo's shape (`contactNumbers`, `senderNumber`, `templateId`) is accepted too, so a Brevo client can point its API URL here; its API key must equal `WHATSAPP_API_KEY`. At most 50 recipients per request; a `meta` object you send is stored as `meta.client`. The catcher has its own rate limit of 3000 requests/min per IP.

---

## Deploy (Coolify / Traefik)

1. Deploy from this repo as **one Dockerfile**.  
2. Route HTTPS to container port **9090**.  
3. Publish **TCP** `2525` and `2775` separately — SMTP/SMPP are not HTTP and do not use Traefik HTTP routers.  
4. Set production env:

| Variable | Example |
|----------|---------|
| `PUBLIC_URL` | `https://tingg.example.com` |
| `CORS_ORIGINS` | `https://tingg.example.com` |
| `COOKIE_SECURE` | `true` |
| `JWT_SECRET` | long random |
| `LOGIN_SECRET` | master secret the rotating TOTP keys are derived from |
| `DOMAIN` | hostname for compose Traefik `Host()` |

`docker-compose.yml` includes Traefik labels (`Host()`, TLS, forwarded proto). The app trusts `X-Forwarded-*` so Secure cookies work behind the proxy.

---

## Environment

See [`.env.example`](.env.example). **Required:** `JWT_SECRET`, `LOGIN_SECRET`.

| Key | Default | Notes |
|-----|---------|--------|
| `HTTP_PORT` | `9090` | UI + API |
| `SMTP_PORT` | `2525` | Email |
| `SMPP_PORT` | `2775` | SMS |
| `SMPP_SYSTEM_ID` | `test` | SMPP bind |
| `SMPP_PASSWORD` | `test` | SMPP bind |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | — | Shared SMTP login (set both). With this or any environment `smtp` login set, SMTP rejects mail sent without a valid login |
| `WHATSAPP_API_KEY` | — | Key the WhatsApp catcher requires (required in production) |
| `MAX_MESSAGES` | `5000` | In-memory ring buffer |
| `SERVE_UI` | `true` | Serve `ui/dist` from Express |
| `PUBLIC_URL` | — | Public HTTPS origin |
| `CORS_ORIGINS` | localhost list | Credentialed CORS allowlist |
| `COOKIE_SECURE` | `false` | `true` on HTTPS |
| `TOTP_WINDOW` | `1` | ±30s clock skew |
| `TOTP_ROTATION_DAYS` | `15` | Days each Authenticator key lasts (whole, ≥ 4); changing it starts new keys |
| `TOTP_ISSUER` | `Tingg` | Authenticator issuer |
| `TOTP_LABEL` | `devs` | Authenticator account label |
| `QR_TEAMS_WEBHOOK_URL` | — | Teams Workflows webhook; set = post keys 3 days before each switch (secret) |
| `JWT_ACCESS_EXPIRES` | `1h` | Access cookie TTL |
| `JWT_REFRESH_EXPIRES` | `7d` | Refresh cookie TTL |
| `STORE_MAX_MB` | `300` | In-memory budget for stored messages; oldest evicted first |
| `ENVIRONMENTS` | — | JSON list of dev environments for the inbox filter (below) |

### Environment filter

`ENVIRONMENTS` is optional. Without it, anyone can still group messages in the inbox: fill in any
of the header search, **From** and **To** (they suggest every sender and recipient seen), click
the bookmark at the end of the search box and name it. The **Saved** dropdown in front of the
search brings it back; the bin icon deletes it. Saved filters are kept in that browser only (not
shared). The environment dropdown only appears when `ENVIRONMENTS` is set. What saved filters
can't do is tell SMS apart: all SMS share one
sender ID, so splitting SMS per environment needs each environment's own SMPP login below.

Set `ENVIRONMENTS` to one line of JSON describing each dev environment:

```env
ENVIRONMENTS={"environments":[{"name":"dev1","email":"noreply@dev1.example.com","whatsapp":"+10000000001","smpp":{"systemId":"dev1","password":"secret1"},"smtp":{"username":"dev1","password":"mail-secret1"}},{"name":"dev2","email":"noreply@dev2.example.com","smpp":{"systemId":"dev2","password":"secret2"}}]}
```

The inbox then shows an environment dropdown beside the search box. A message belongs to an
environment when:

| Channel | Matched by |
|---------|------------|
| Email | Its own SMTP login (`smtp.username`) if it has one; otherwise sender address is **exactly** `email` (case-insensitive) |
| SMS | It arrived over that environment's own SMPP login (`smpp.systemId`) |
| WhatsApp | Sender is `whatsapp`, compared by digits (`+254 700…` matches `254700…`) |

SMS are matched by login, not sender: message-service sends the SACCO's **sender ID** as
`source_addr`, and several environments can share one. Point each environment's message-service
at Tingg with its own `systemId` / `password` (SMPP limits: ≤ 15 and ≤ 8 characters). The shared
`SMPP_SYSTEM_ID` login keeps working; its SMS just belong to no environment.

Any field can be left out if the environment doesn't use that channel.

Labels backed by a login are authenticated: SMS (SMPP login) and email from environments with
an `smtp` login. The others trust the sender, which anyone who can reach the SMTP port or
`/whatsapp/send` can set, so give every environment an `smtp` login if email labels matter.

SMTP logins: once `SMTP_USERNAME` or any environment `smtp` login is set, Tingg refuses mail
sent without a valid login (535), so point every client at one. Each environment's login must
match the username/password in that environment's message-service SMTP credentials. Like SMPP,
SMTP here has no TLS: logins cross the network in plain text, so keep these ports on a private
network.

Invalid JSON, duplicate names or a reused `systemId` / SMTP `username` stop the server at
startup with an error naming the problem.

---

## Project layout

```
app.js                 Express bootstrap (helmet, CORS, rate limits)
server/smpp.js         SMS (SMPP)
server/smtp.js         Email (SMTP)
server/http.js         API + static UI
server/whats-app.js    WhatsApp HTTP catcher
api/                   Auth, messages, SSE
lib/auth.js            TOTP + JWT cookies
lib/teams-qr.js        Authenticator key post to Teams before each switch
ui/                    React inbox (Vite)
Dockerfile             Multi-stage: build UI + one runtime image
docker-compose.yml     Ports + Traefik domain labels
```

---

## License

This project is licensed under the **GNU Affero General Public License v3.0** — see [LICENSE](LICENSE).

If you run a modified version as a network service, AGPL requires you to offer the corresponding source to users of that service.
