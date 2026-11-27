<div align="center">

# SlimLink URL Shortener

### Create, share, and understand every link.

A polished URL management workspace with private accounts, verified email sign-in, QR codes, and click analytics.

[![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-43853d?logo=node.js&logoColor=white)](https://nodejs.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47a248?logo=mongodb&logoColor=white)](https://www.mongodb.com/atlas)

</div>

---

## About

SlimLink is a full-stack link management application. Create short links with custom aliases and optional expiry dates, share them as QR codes, and review click activity in a private dashboard.

The frontend is a React/Vite single-page app. The API is an Express service backed by MongoDB and Mongoose. User accounts require email verification before login. For a hosted setup, deploy the frontend to Vercel, the API to Render, and connect both environments to MongoDB Atlas.

## Features

- **Email accounts:** Registration, password hashing, email verification, login, password changes, and JWT-protected routes.
- **Link management:** Random or custom short codes, URL validation, expiration, search, filters, sorting, pagination, editing, and deletion.
- **Analytics:** Dashboard totals, click timelines, recent events, referrer/browser/device breakdowns, and per-link details.
- **Click tracking:** Best-effort event tracking; raw IP addresses are not retained.
- **QR codes:** Preview and download a PNG for each short URL.
- **Privacy and safety:** Per-user ownership, hashed one-time verification tokens, rate limits, request validation, Helmet, and configurable CORS.
- **Responsive dark UI:** Dashboard, link library, analytics, account settings, and public landing page.

## Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, Vite, React Router, Axios, Tailwind CSS, Recharts, Lucide, QRCode |
| Backend | Node.js, Express, JavaScript, Zod, JWT, bcryptjs, Nodemailer |
| Data | MongoDB, Mongoose |
| Tests | Vitest, Supertest, MongoDB Memory Server, mocked SMTP |
| Hosting | Vercel (frontend), Render (API), MongoDB Atlas (database) |

## Architecture

```text
Browser ── HTTPS ──> Vercel static frontend
                         │ VITE_API_BASE_URL
                         ▼
                   Render Express API ── TLS ──> MongoDB Atlas
                         │
                         ├── SMTP provider (verification email)
                         └── Public redirects and QR destinations
```

`PUBLIC_BASE_URL` is the short-link origin. It is independent of the API URL used by the frontend.

## Run locally

### Requirements

- Node.js 20.19 or newer (Node 22 LTS recommended)
- npm
- Local MongoDB or a MongoDB Atlas cluster
- SMTP credentials for real verification emails (or a development SMTP inbox)

### Install and configure

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `.env` and set a strong private `JWT_SECRET`, a working `MONGO_URI`, and the SMTP values. The example uses the local database `smart_url_db`; local and production data are separate unless you migrate them intentionally.

For local development:

```env
FRONTEND_URL=http://localhost:5173
PUBLIC_BASE_URL=http://localhost:5000
VITE_API_BASE_URL=/api
```

Start the API in one terminal, then the frontend in another:

```powershell
npm start
```

```powershell
npm run dev:client
```

Open <http://localhost:5173>, register with an inbox you can access, open the verification email, and then sign in. Verification links expire in 15 minutes. Resend is rate limited and uses a short cooldown.

| Command | Purpose |
| --- | --- |
| `npm start` | Start the API |
| `npm run dev:client` | Start the Vite development server |
| `npm test` | Run the API and authentication test suite |
| `npm run check:smtp` | Check SMTP connection/authentication without sending an email |
| `npm run build` | Create the production frontend in `dist/` |
| `npm run preview` | Preview the production frontend build |

## Environment variables

| Variable | Used by | Description |
| --- | --- | --- |
| `PORT` | API | Port provided by Render; local default is 5000 |
| `NODE_ENV` | API | Set to `production` on Render |
| `MONGO_URI` | API | MongoDB connection string; never use a `VITE_` prefix |
| `JWT_SECRET` | API | Private signing secret, at least 32 characters |
| `FRONTEND_URL` | API | Allowed browser origin(s), comma-separated; first origin builds verification links |
| `PUBLIC_BASE_URL` | API | Public short-link origin, such as `https://go.example.com` |
| `SMTP_HOST` | API | SMTP hostname |
| `SMTP_PORT` | API | SMTP port, commonly 587 or 465 |
| `SMTP_SECURE` | API | `true` for implicit TLS, typically port 465; otherwise `false` |
| `SMTP_USER` | API | SMTP username |
| `SMTP_PASSWORD` | API | SMTP password or provider key |
| `EMAIL_FROM` | API | Verified sender, e.g. `Smart URL Shortener <links@example.com>` |
| `VITE_API_BASE_URL` | Frontend build | API origin ending in `/api`; local default is `/api` |

Never add `.env` or provider credentials to GitHub. `VITE_` variables are included in the browser build and must contain no secrets.

### Gmail SMTP

For Gmail, use these API-side settings in `.env`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-full-gmail-address@gmail.com
SMTP_PASSWORD=your-16-character-google-app-password
EMAIL_FROM=SlimLink <your-full-gmail-address@gmail.com>
```

Enable 2-Step Verification on the Google account and create an App Password for mail. `SMTP_USER` should be the full Gmail address. `EMAIL_FROM` should use that same address, or a sender alias Gmail has authorized. The mailer strips spaces from a Gmail App Password in case it was copied in grouped form. Never use your regular Google account password. After changing SMTP values, restart the API so the process reloads `.env`.

Check the SMTP host, TLS mode, and authentication without sending mail:

```powershell
npm run check:smtp
```

This command reads local `.env`, never prints credential values, and sends no email. A successful result confirms SMTP connection/authentication, but cannot confirm inbox delivery. If registration still does not result in an email:

1. Confirm the browser is posting to the intended backend (`POST /api/auth/register`) and inspect the response message. An SMTP failure happens after the unverified user record is created; the response explicitly says this and offers resend.
2. Watch the API terminal during registration. It logs only a safe error category and remediation, never the SMTP response text, recipient, or token.
3. Check Gmail Spam, Promotions, and All Mail; search for `subject:(Verify your email)`.
4. Check that `FRONTEND_URL` is the exact frontend origin. Local links should open `http://localhost:5173/verify-email`; production links must use the Vercel origin, not the API origin.
5. Use **Resend verification email** for an existing unverified account. It intentionally gives a generic response to protect account privacy and enforces a 60-second per-account cooldown plus an IP rate limit.

The verification link has a 15-minute lifetime and is single use. After editing a deployment environment variable, restart/redeploy the backend. `check:smtp` can also run in the host environment to distinguish SMTP connectivity from mailbox filtering.

For the full production sequence, use [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md).

## MongoDB Atlas setup

The app reads the connection from `MONGO_URI`; the same API works locally and when hosted. In production, put the Atlas URI into the **Render API service's** environment settings. Do not put it in Vercel.

### With the Atlas CLI

Authenticate with the CLI. If you do not have a cluster yet, its guided setup can provision one and a database user:

```powershell
atlas auth login
atlas setup
```

Choose a region close to your API, decline sample data for this project, and save the cluster name, project ID, and database-user credentials privately. If you already have a cluster, do not run setup to create another; get its connection string from the Atlas UI or use the CLI command below. See the [Atlas CLI quickstart](https://www.mongodb.com/docs/atlas/cli/current/atlas-cli-quickstart/).

Create a database user with only the access it needs: read/write on `smart_url_db`. In Atlas, use **Security → Database Access**. The database and collections are created when the application first writes data.

In **Security → Network Access**, allow your development computer's current public IP for local testing. After creating the Render backend, add its outbound IP ranges from Render's **Connect → Outbound** panel to the Atlas access list. Atlas accepts connections only from allowed addresses; avoid `0.0.0.0/0` for production. See [Atlas IP access lists](https://www.mongodb.com/docs/atlas/security/ip-access-list/) and [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses).

Get the Atlas connection string from the Atlas UI or CLI:

```powershell
atlas clusters connectionStrings describe <cluster-name> --projectId <project-id>
```

Set the result as Render's `MONGO_URI`, adding the database path `smart_url_db` if it is not already present. URL-encode special characters in the database username or password. Keep the URI private. See the [Atlas connection documentation](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/).

### Keep or migrate local data

Atlas starts as a separate production database. Deploying the app does **not** copy accounts or links from local MongoDB. If you want those records in production, back up local data and restore it into Atlas with MongoDB Database Tools (`mongodump` and `mongorestore`) before users switch to the live app. Keep the backup private and verify it after restore. Otherwise, leave Atlas empty and let production users create accounts.

## Deploy to GitHub, Render, Vercel, and Atlas

### 1. Upload the source to GitHub

The `.gitignore` excludes `.env` files (while keeping `.env.example`), dependencies, build output, logs, editor state, provider state, and common key files. Review files before the first push:

```powershell
git status --short
git check-ignore .env node_modules dist
```

If this folder is not already a Git checkout, initialize and commit it:

```powershell
git init
git add .
git status --short
git commit -m "Prepare Smart URL Shortener for deployment"
```

Create an empty GitHub repository, add it as `origin`, and push your chosen branch:

```powershell
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
git branch -M main
git push -u origin main
```

Do not push `.env`, database dumps, SMTP credentials, Atlas connection strings, or JWT secrets. If a secret was committed, rotate it; a later deletion does not remove it from Git history. Add a license only after choosing the terms you want others to use.

### 2. Deploy the backend to Render

**Recommended: deploy the Express API separately on Render.** Vercel can run Express as a serverless function, but this project already has an Express API with public redirects, MongoDB, SMTP, and health checks. A Render Web Service is the simpler fit and provides a stable API origin. Vercel's Express option is possible but treats the app as a function and applies Vercel Function limits ([Vercel Express docs](https://vercel.com/docs/frameworks/backend/express)).

This repository includes `render.yaml` as a Render Blueprint. Create a Blueprint from the GitHub repository, then supply the values marked as unsynchronized secrets. Or create a Web Service manually with:

- **Build command:** `npm ci`
- **Start command:** `npm start`
- **Health check path:** `/health`

Set these values in the Render API service:

- `NODE_ENV=production`
- `MONGO_URI` = Atlas URI for `smart_url_db`
- `JWT_SECRET` = unique random secret (the Blueprint can generate it)
- `FRONTEND_URL` = exact Vercel production origin, e.g. `https://your-app.vercel.app`
- `PUBLIC_BASE_URL` = public click domain, initially the Render API URL unless you configure a custom short domain
- All SMTP variables from the table above

Render supplies `PORT`; do not hardcode it. Wait for `/health` to report healthy before connecting the frontend. See Render's [Web Service setup](https://render.com/docs/web-services), [environment variables](https://render.com/docs/configure-environment-variables), and [health checks](https://render.com/docs/health-checks).

### 3. Deploy the frontend to Vercel

Import the GitHub repository into Vercel. Configure:

- **Framework preset:** Vite (or Other)
- **Install command:** `npm ci`
- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Environment variable:** `VITE_API_BASE_URL=https://YOUR-RENDER-SERVICE.onrender.com/api`

The included `vercel.json` routes frontend paths to `index.html`, so paths such as `/login` and `/verify-email` load directly. Set Render's `FRONTEND_URL` to the production Vercel origin (add preview origins only if intended). Redeploy Render after changing CORS origins; redeploy Vercel after changing `VITE_API_BASE_URL`.

### 4. Configure the public short-link URL

`PUBLIC_BASE_URL` is independent of `VITE_API_BASE_URL`. Set it to the Render backend URL for the first deployment. For a custom short domain, point its DNS to the backend and change `PUBLIC_BASE_URL` to that domain. The value is used for generated URLs and QR codes.

| Where | Variable | Example |
| --- | --- | --- |
| Render API | `MONGO_URI` | `mongodb+srv://.../smart_url_db?...` |
| Render API | `FRONTEND_URL` | `https://your-app.vercel.app` |
| Render API | `PUBLIC_BASE_URL` | `https://your-api.onrender.com` |
| Vercel build | `VITE_API_BASE_URL` | `https://your-api.onrender.com/api` |

## API overview

Protected routes require `Authorization: Bearer <JWT>`. The server derives ownership from the verified JWT; clients do not supply owner IDs.

| Method | Route | Access |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Public; creates unverified account and sends email |
| `POST` | `/api/auth/verify-email` | Public; consumes one-time token |
| `POST` | `/api/auth/resend-verification` | Public; generic response and rate limited |
| `POST` | `/api/auth/login` | Public; verified account required |
| `GET` | `/api/auth/me` | Authenticated |
| `PATCH` | `/api/auth/password` | Authenticated |
| `POST` | `/api/urls` | Authenticated |
| `GET` | `/api/urls` | Authenticated; search, filters, sort, pagination |
| `GET` | `/api/urls/dashboard` | Authenticated |
| `GET` | `/api/urls/:shortCode` | Owner |
| `PATCH` | `/api/urls/:shortCode` | Owner |
| `DELETE` | `/api/urls/:shortCode` | Owner; removes click history |
| `GET` | `/api/urls/:shortCode/analytics` | Owner; optional date range |
| `GET` | `/api/urls/:shortCode/qr` | Owner; PNG |
| `GET` | `/:shortCode` | Public redirect; 404 unknown, 410 expired |
| `GET` | `/health` | Public health check |

## Test and build

```powershell
npm test
npm run build
```

Tests use an ephemeral MongoDB instance and mock SMTP, so they do not send real email. Configure live SMTP only when testing delivery into an inbox you control.

## Security notes

- Passwords use bcrypt. JWTs are issued only after email verification and are validated on protected routes.
- Verification tokens are cryptographically random; only SHA-256 hashes are stored. Tokens expire and successful use removes the record.
- SMTP, MongoDB, and JWT secrets belong only in local `.env` or backend-host secret settings.
- Restrict CORS to known frontend origins, use a least-privilege Atlas database user, and allowlist Render outbound IP ranges in Atlas.
- Click analytics do not store raw visitor IP addresses.

## Known limitations

- `npm run check:smtp` proves SMTP reachability/authentication but does not send a message or guarantee inbox placement. Provider filtering and delivery must be checked with a real test registration to an inbox you control.
- Resend intentionally returns the same public response for existing and nonexistent emails, so the UI cannot confirm that a resend was actually sent.
- The production frontend build currently emits a large JavaScript chunk warning due to the charting/application bundle; the build succeeds, but code splitting could reduce initial download size.
- The Express API is designed for a Render Web Service. A Vercel Express function deployment would need separate validation against Vercel's serverless limits and lifecycle behavior.

## License

No license has been selected. Add a `LICENSE` file before presenting this repository as open source; without one, standard copyright restrictions apply.
