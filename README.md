<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:050505,35:18181b,70:047857,100:10b981&height=230&section=header&text=FreeWA-OTP&fontSize=64&fontColor=ffffff&animation=fadeIn&fontAlignY=36&desc=INDEPENDENT%20DEVELOPER%20PROJECT%20%7C%20WHATSAPP%20OTP%20INFRASTRUCTURE&descAlignY=58&descSize=13" width="100%" />

<br />

<img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=20&duration=2500&pause=800&color=10B981&center=true&vCenter=true&width=780&lines=OTP+infrastructure%2C+without+the+noise.;Build+the+gateway.+Own+the+flow.;Secure+delivery+for+real+applications.;Think.+Build.+Test.+Ship.;Sometimes+the+connection+needs+a+reconnect." />

<br /><br />

<a href="https://github.com/f4did"><img src="https://img.shields.io/badge/GitHub-f4did-181717?style=for-the-badge&logo=github" /></a>
<a href="https://freewaotp.pages.dev"><img src="https://img.shields.io/badge/Live%20Console-FreeWA--OTP-10b981?style=for-the-badge&logo=cloudflare&logoColor=white" /></a>
<img src="https://img.shields.io/badge/License-MIT-7c3aed?style=for-the-badge" />

</div>

---

<div align="center">

### `SYSTEM INITIALIZED`

```text
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│   PROJECT        FREEWA-OTP                                  │
│   PROCESS        WHATSAPP OTP GATEWAY                        │
│   ENVIRONMENT    NODE.JS / REACT / SELF-HOSTED               │
│   PRIMARY MODE   BUILD / SECURE / DELIVER                    │
│   PROVIDERS      BAILEYS + META CLOUD API                    │
│   STATUS         READY FOR EXPERIMENTATION                   │
│                                                              │
│   WARNING: PRODUCTION NEEDS PERSISTENT AUTH STORAGE.         │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

</div>

## `01 // what_is_this.exe`

**FreeWA-OTP** is an independent, self-hosted WhatsApp OTP gateway with a React control console.

It gives applications a clean API for sending and verifying one-time passwords while keeping sender management, API keys, templates, rate limits, logs, and testing in one place.

This project is built and maintained by **Farid — F4DID**.

## `02 // capabilities.exe`

| Capability | What it does |
| --- | --- |
| **Sender Pool** | Pair and manage multiple WhatsApp senders with rotation support. |
| **OTP API** | Send and verify OTPs through app-specific endpoints. |
| **API Keys** | SHA-256 hashed keys with timing-safe authentication. |
| **Message Designer** | Customize spacing, emphasis, and OTP preview text. |
| **Security Controls** | Admin password, JWT sessions, rate limits, CORS, and IP allowlists. |
| **Dual Provider** | Baileys for self-hosting or Meta Cloud API for official delivery. |
| **Developer Console** | Apps, logs, test console, API docs, sender health, and settings. |

## `03 // architecture.exe`

```text
FREEWA-OTP/
│
├── web/                  React 19 dashboard and console UI
├── src/                  Express API, OTP engine, auth and WhatsApp providers
├── assets/               Branding and project artwork
├── data/                 Runtime apps, keys, logs and settings
├── auth_info/            Persistent WhatsApp sessions
├── .env.example          Safe environment template
├── render.yaml           Node deployment blueprint
└── README.md             You are here
```

## `04 // quick_start`

### Requirements

- Node.js 20+
- npm
- A dedicated WhatsApp sender number for Baileys

### Run locally

```bash
npm install
copy .env.example .env
npm run build
npm start
```

Open `http://localhost:3000`, go to **Auth**, pair a sender, create an app, generate an API key, and test the gateway.

### Minimum environment

```env
PORT=3000
WHATSAPP_PROVIDER=baileys
DEV_MODE=false
ADMIN_PASSWORD=use-a-long-password
JWT_SECRET=use-a-long-random-secret
```

Keep `auth_info/` and `data/` on persistent storage in production. Never commit `.env`, WhatsApp auth files, generated JWT secrets, or live API keys.

## `05 // api_surface`

Send an OTP:

```bash
curl -X POST "http://localhost:3000/api/v1/apps/my-app/send-otp" \
  -H "Content-Type: application/json" \
  -H "x-api-key: wa_live_YOUR_KEY" \
  -d '{"phone":"919876543210"}'
```

Verify an OTP:

```bash
curl -X POST "http://localhost:3000/api/v1/apps/my-app/verify-otp" \
  -H "Content-Type: application/json" \
  -H "x-api-key: wa_live_YOUR_KEY" \
  -d '{"phone":"919876543210","otp":"482915"}'
```

The dashboard **Docs** tab includes JavaScript, Node.js, Python, and cURL examples.

## `06 // customer_portal`

The public customer portal is served at `/`. Provider administration is isolated at `/admin`.

### Customer sign-in

1. Customer opens `/` and enters their phone number.
2. FreeWA-OTP sends a login OTP through the configured provider.
3. After verification, a customer account and private `fw_live_...` API key are created.
4. The customer can view usage, rotate the key, read integration examples, and contact support.

### Customer API

Send an OTP with the customer key:

```bash
curl -X POST "https://your-freewa-domain.example/api/v1/customer/send-otp" \
  -H "Content-Type: application/json" \
  -H "x-api-key: fw_live_YOUR_CUSTOMER_KEY" \
  -d '{"phone":"9876543210"}'
```

Verify the OTP:

```bash
curl -X POST "https://your-freewa-domain.example/api/v1/customer/verify-otp" \
  -H "Content-Type: application/json" \
  -H "x-api-key: fw_live_YOUR_CUSTOMER_KEY" \
  -d '{"phone":"9876543210","otp":"482910"}'
```

Customer limits, bans, and provider-side logs are controlled by the admin at `/admin`. A suspended customer sees a review/support flow instead of API access.

### Persistent storage migration

The dedicated Cloudflare D1 database `freewaotp-db` is provisioned and its schema is in `migrations/0001_freewaotp_storage.sql`. The dedicated R2 bucket `freewaotp-storage` is also provisioned. The current persistence bridge keeps the existing JSON format, restores snapshots from R2 at startup, and mirrors every local write to R2. This lets the Render service keep its current APIs while gaining durable recovery; D1 is reserved for the next structured-data cutover.

### Sender ownership rules

- Every account has its own `fw_live_...` API key and its own WhatsApp sender pool.
- Numbers added from `/admin` belong to the provider admin and are never selected for customer API requests.
- Customers add and pair their own WhatsApp numbers from the customer workspace. Their API can select only those numbers.
- The admin sees all customer numbers in clear form for support, plus all customer activity logs. Customers see only their own numbers.
- Customer OTP sending requires at least one active customer-owned Baileys sender.

### Wire it into anything

The API is intentionally framework-neutral. The same flow works in a website backend, mobile backend, Telegram/Discord bot, CRM, WordPress plugin, serverless function, cron job, or automation tool:

1. Store `fw_live_...` in a server-side secret named `FREEWA_API_KEY`.
2. When a user starts sign-in, call `POST /api/v1/customer/send-otp`.
3. Display an OTP input in your own UI.
4. Call `POST /api/v1/customer/verify-otp` with the same phone and entered code.
5. Create your session only after `verified: true`.
6. Handle `401` as an invalid/revoked key, `403` as a banned account, and `429` as a limit/cooldown response.

Python:

```python
import os
import requests

BASE = "https://your-freewa-domain.example"
HEADERS = {"x-api-key": os.environ["FREEWA_API_KEY"]}

requests.post(
    f"{BASE}/api/v1/customer/send-otp",
    headers=HEADERS,
    json={"phone": "9876543210"},
    timeout=20,
).raise_for_status()

verified = requests.post(
    f"{BASE}/api/v1/customer/verify-otp",
    headers=HEADERS,
    json={"phone": "9876543210", "otp": user_entered_otp},
    timeout=20,
).json()
```

Automation tools such as n8n, Make, Zapier, or custom workers only need an HTTP POST node with the `x-api-key` header and a JSON body. Keep the key in the tool's encrypted secret/credential store, never in a public workflow export.

## `07 // technology_stack`

<div align="center">

<img src="https://skillicons.dev/icons?i=nodejs,express,react,typescript,vite,tailwind,cloudflare,git&theme=light" />

</div>

```text
RUNTIME        Node.js · Express
FRONTEND       React 19 · TypeScript · Vite · Tailwind CSS
WHATSAPP       Baileys · Meta Cloud API
SECURITY       JWT · SHA-256 · rate limiting · CORS
DEPLOYMENT     Cloudflare Pages · Render · VPS-compatible
```

## `08 // current_operations`

```diff
+ Independent FreeWA-OTP branding and UI
+ Light-only professional dashboard
+ Multiple sender pool support
+ Baileys pairing and reconnect diagnostics
+ Official Meta Cloud API fallback
+ Production environment template

! Status: Operational
! Priority: Keep delivery reliable and secrets private.
```

## `09 // developer_manifesto`

<div align="center">

### A few rules this project follows.

</div>

```text
01. Own the deployment path.
02. Never ship secrets with the source.
03. Make the failure state useful.
04. Build the dashboard for the operator, not just the API.
05. Prefer clear infrastructure over hidden magic.
06. Test the real connection, not only the happy path.
```

> “Build the gateway. Own the flow.”

## `10 // credits_and_attribution`

**Project maintainer:** [Farid / F4DID](https://github.com/f4did)

**Original project reference:** this independent FreeWA-OTP distribution evolved from [OpenWA-OTP by UmangSattawan](https://github.com/UmangSattawan/OpenWA-OTP). The upstream project and its MIT license are acknowledged here for transparency.

**Open-source credits:**

- [Baileys](https://github.com/WhiskeySockets/Baileys) — WhatsApp Web protocol library.
- [React](https://react.dev/) and [React DOM](https://react.dev/) — dashboard UI runtime.
- [Express](https://expressjs.com/) — HTTP API server.
- [Vite](https://vite.dev/) — frontend build tooling.
- [Tailwind CSS](https://tailwindcss.com/) — utility-first styling.
- [Lucide](https://lucide.dev/) — interface icons.
- [Cloudflare Pages](https://pages.cloudflare.com/) — frontend deployment platform.

FreeWA-OTP is provided under the MIT License. Please preserve the license and attribution notices when redistributing the source.

## `11 // establish_connection`

<div align="center">

### BUILD SOMETHING USEFUL.

Questions, improvements, security reports, and interesting ideas are welcome.

<br /><br />

<a href="https://github.com/f4did"><img src="https://img.shields.io/badge/EXPLORE_F4DID-181717?style=for-the-badge&logo=github&logoColor=white" /></a>
<a href="https://freewaotp.pages.dev"><img src="https://img.shields.io/badge/OPEN_FREEWA--OTP-10b981?style=for-the-badge&logo=cloudflare&logoColor=white" /></a>

<br /><br />

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:10b981,50:047857,100:050505&height=130&section=footer&animation=twinkling" width="100%" />

**FreeWA-OTP — engineered independently by F4DID.**

<sub>Designed with intent. Built through experimentation. Powered by persistence.</sub>

</div>
