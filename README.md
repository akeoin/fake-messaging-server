# Tingg (fake-messaging-server)

Local / staging **fake SMS · email · WhatsApp** receivers with a live **inbox UI**, protected by **shared TOTP** (Authenticator) + cookie JWTs.

One process (or one Docker image) listens on:

| Channel  | Port   | Protocol / path |
|----------|--------|-----------------|
| SMS      | `2775` | SMPP |
| Email    | `2525` | SMTP |
| WhatsApp | `9090` | `POST /whatsapp/send` |
| API      | `9090` | Auth, messages, SSE |
| UI       | `9090` | Built SPA (Docker) — or Vite `:5173` in local dev |

---

## Quick start (local, without Docker)

```bash
cp .env.example .env
# edit JWT_SECRET + LOGIN_SECRET
npm install
npm run qr          # print otpauth URL + QR — scan with Authenticator
npm start           # SMPP + SMTP + HTTP API on 2775 / 2525 / 9090
npm run build:ui    # optional: serve UI from :9090
# or for hot reload UI:
npm run dev:ui      # http://localhost:5173 (proxies API → :9090)
```

Open the inbox, enter the **6-digit TOTP** from Authenticator, and messages appear live via SSE.

---

## Docker (single image, all ports)

```bash
cp .env.example .env
# set JWT_SECRET, LOGIN_SECRET
# for HTTPS deploy also set:
#   PUBLIC_URL=https://tingg.your-domain.com
#   COOKIE_SECURE=true
#   CORS_ORIGINS=https://tingg.your-domain.com
#   DOMAIN=tingg.your-domain.com

docker compose up --build -d
```

Exposes:

- **9090** — UI + REST + WhatsApp + SSE  
- **2525** — SMTP  
- **2775** — SMPP  

Health: `GET /health`

```bash
# enroll Authenticator against the container env
docker compose run --rm tingg node scripts/print-qr.js
```

### Coolify / Traefik

1. Deploy this repo as **one Dockerfile** service.  
2. Set the HTTP domain on port **9090** (labels in `docker-compose.yml` already declare Traefik `Host()` + forwarded proto).  
3. Map **TCP** ports **2525** and **2775** on the host (or Coolify “ports” UI) — SMTP/SMPP are not HTTP and do not go through Traefik HTTP routers.  
4. Env:

| Variable | Production value |
|----------|------------------|
| `PUBLIC_URL` | `https://tingg.your-domain.com` |
| `CORS_ORIGINS` | same origin (or comma list) |
| `COOKIE_SECURE` | `true` |
| `JWT_SECRET` | long random |
| `LOGIN_SECRET` | shared Base32 TOTP secret |
| `DOMAIN` | hostname for Traefik `Host()` (compose) |

The app sets `trust proxy` so `X-Forwarded-Proto` / `X-Forwarded-For` from Traefik are respected for secure cookies.

Security headers come from **Helmet**. Rate limits: 300 req/min global, 20/min on `POST /auth/login`.

---

## TOTP authentication

All inbox users share **one** Authenticator enrollment (`LOGIN_SECRET`).

### 1. Generate a secret

```bash
node -e "console.log(require('speakeasy').generateSecret({length:20}).base32)"
```

Put the Base32 string in `.env` as `LOGIN_SECRET=...`.

### 2. Enroll Authenticator

```bash
npm run qr
# or: docker compose run --rm tingg node scripts/print-qr.js
```

Scan the QR (or paste the `otpauth://…` URL) into Google Authenticator / 1Password / Authy.

Issuer/label defaults: `Tingg:devs` (`TOTP_ISSUER` / `TOTP_LABEL`).

### 3. Login flow

1. UI → enter 6-digit code  
2. `POST /auth/login` `{ "code": "123456" }`  
3. Server verifies TOTP (`TOTP_WINDOW`, default ±1 × 30s), sets **httpOnly** cookies:
   - `access_token` (default 1h)
   - `refresh_token` (default 7d)
4. Protected routes require the access cookie (or `Authorization: Bearer …`)

| Method | Path | Auth |
|--------|------|------|
| `POST` | `/auth/login` | TOTP body |
| `POST` | `/auth/refresh` | refresh cookie |
| `POST` | `/auth/logout` | clears cookies |
| `GET`  | `/auth/me` | access cookie |
| `GET`  | `/messages` | access |
| `GET`  | `/messages/:id` | access |
| `DELETE` | `/messages` | access |
| `GET`  | `/events/messages` | access (SSE) |
| `GET`  | `/health` | open |
| `POST` | `/whatsapp/send` | open (catcher) |

SSE: `GET /events/messages` — UI uses `EventSource` with credentials; no polling.

---

## Pointing services at Tingg

**SMS (SMPP)** — e.g. message-service Onfon/local:

- host = Docker host / service name  
- port = `2775`  
- `system_id` / `password` = `SMPP_SYSTEM_ID` / `SMPP_PASSWORD`

**Email (SMTP)** — any client:

- host + port `2525`  
- auth optional (any user/pass accepted)  
- no TLS (`STARTTLS` disabled for local catch)

**WhatsApp HTTP**

```bash
curl -s -X POST http://localhost:9090/whatsapp/send \
  -H 'Content-Type: application/json' \
  -d '{"to":"+254700000000","body":"hello from test"}'
```

---

## Environment reference

See [`.env.example`](.env.example). Required: `JWT_SECRET`, `LOGIN_SECRET`.

| Key | Default | Notes |
|-----|---------|-------|
| `HTTP_PORT` | `9090` | UI + API |
| `SMTP_PORT` | `2525` | Email |
| `SMPP_PORT` | `2775` | SMS |
| `SERVE_UI` | `true` | Serve `ui/dist` from Express |
| `PUBLIC_URL` | — | Public HTTPS origin |
| `CORS_ORIGINS` | localhost list | Credentialed CORS allowlist |
| `COOKIE_SECURE` | `false` | `true` on HTTPS |
| `TOTP_WINDOW` | `1` | ±30s clock skew |

---

## Project layout

```
app.js              # Express + helmet + CORS + rate limits + starts listeners
server/smpp.js      # SMS
server/smtp.js      # Email
server/http.js      # API + static UI
server/whats-app.js # WhatsApp catcher
api/                # Auth, messages, SSE
lib/auth.js         # TOTP + JWT cookies
ui/                 # React inbox (Vite)
Dockerfile          # Multi-stage: build UI + one runtime image
docker-compose.yml  # Ports + Traefik domain labels
```

---

## License

Private / internal use (Wakandi / Akeo).
