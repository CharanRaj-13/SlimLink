# SlimLink deployment checklist

## Before pushing to GitHub

- [ ] Review `git status --short` and confirm `.env`, database dumps, and private keys are absent.
- [ ] Confirm `git check-ignore .env node_modules dist` lists all three paths.
- [ ] Run `npm test` and `npm run build`.
- [ ] Do not commit a real SMTP password, Atlas URI, or JWT secret.
- [ ] Choose a license before describing the repository as open source.

## MongoDB Atlas

- [ ] Create or select the production Atlas project and cluster.
- [ ] Create a database user with read/write access only to `smart_url_db`.
- [ ] Add the development machine's public IP for local Atlas access, if needed.
- [ ] Deploy the Render service, then add all of its outbound IP ranges to Atlas Network Access.
- [ ] Avoid `0.0.0.0/0` for production access.
- [ ] Save the `mongodb+srv://` connection string privately; encode special characters in credentials.
- [ ] If existing local data must be retained, back it up and restore it to Atlas before switching production users.

## Render API

- [ ] Create the Render Blueprint from `render.yaml` or create a Node Web Service manually.
- [ ] Build command: `npm ci`.
- [ ] Start command: `npm start`.
- [ ] Health check: `/health`.
- [ ] Set `NODE_ENV=production`.
- [ ] Set `MONGO_URI` to the Atlas connection string for `smart_url_db`.
- [ ] Set/generate `JWT_SECRET` (32+ random characters; do not reuse the local key).
- [ ] Set `FRONTEND_URL` to the exact HTTPS Vercel origin, without a path.
- [ ] Set `PUBLIC_BASE_URL` to the HTTPS Render API/custom short-link origin.
- [ ] Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM`.
- [ ] Use a verified email sender; for Gmail SMTP use an App Password and authorized From address.
- [ ] Confirm `https://<render-service>/health` returns `healthy`.
- [ ] Use Render logs to check only sanitized SMTP error categories; never paste secrets into logs/issues.

## Vercel frontend

- [ ] Import the GitHub repository into Vercel.
- [ ] Install command: `npm ci`; build command: `npm run build`; output directory: `dist`.
- [ ] Set `VITE_API_BASE_URL=https://<render-service>.onrender.com/api` for Production and any Preview environments you use.
- [ ] Ensure the API URL is public HTTPS and is not localhost; the Vercel build now rejects invalid values.
- [ ] Open `/login`, `/register`, and `/verify-email` directly after deployment to check SPA rewrites.

## End-to-end smoke check

- [ ] Register with an inbox you control and confirm the API returns a verification-required response.
- [ ] Confirm a verification email arrives (also check Spam, Promotions, and All Mail).
- [ ] Open the link and verify the page reports success; then sign in.
- [ ] Confirm a protected dashboard API request succeeds after login.
- [ ] Create a short URL, open it, and confirm redirect and analytics work.
- [ ] Confirm the generated short URL/QR code uses `PUBLIC_BASE_URL`, not localhost.
- [ ] Test resend for an unverified account and wait for the account cooldown before requesting again.
- [ ] Verify an invalid/expired verification link displays the matching UI state.
