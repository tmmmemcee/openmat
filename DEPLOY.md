# Deploying OpenMat on Render (free tier)

This project ships a `render.yaml` **Blueprint** so Render can build all three
pieces (web static site, API web service, Postgres) in one click and then
auto-deploy on every push to `main` on GitHub.

## One-time setup (~2 minutes)

1. Sign in to <https://render.com> with **"Sign in with GitHub"** (use the
   `tmmmemcee` GitHub account). No credit card needed for the free tier.

2. In the Render dashboard: **New → Blueprint**.

3. Point it at this repo: <https://github.com/tmmmemcee/openmat>

4. Render reads `render.yaml` and shows three resources to create:
   - `openmat-web` — static site (free)
   - `openmat-api` — web service (free; spins down after 15 min idle, cold
     starts in ~30 s)
   - `openmat-db` — Postgres (free for 90 days, then $7/mo; you can swap for
     Neon / Supabase later by changing `DATABASE_URL` on `openmat-api`)

5. Click **Apply**. Render kicks off the first deploy. First build takes
   ~3–5 minutes because pnpm has to install everything.

6. While you wait, open the `openmat-api` service page and set its
   `PUBLIC_BASE_URL` env var to your web URL:

   ```
   PUBLIC_BASE_URL = https://openmat-web.onrender.com
   ```

   (or your custom domain). This is what gets baked into emailed director
   links. After you change it, Render auto-redeploys the API.

7. When both services show green ✅, visit the web URL. You should land on the
   public OpenMat home page with the "live demo" widget.

## Verify

- Web home loads → `https://openmat-web.onrender.com/`
- API health → `https://openmat-api-0rjq.onrender.com/api/health` returns
  `{"ok":true}`
- Create an event: click **Create event**, fill the wizard, then check your
  email for the director link. In production the emailed link is *not* written
  to server logs; without `SMTP_URL` nobody receives it, so set SMTP before
  real events (or use the CLI below).

## Day-to-day

Every `git push` to `main` triggers Render to redeploy both services.

```sh
git push                                # auto-deploys web + api
```

## Free-tier limits to know

- **Web service cold start.** Free web services on Render sleep after 15 min
  idle. First request to a sleeping API takes ~30 s. Fine for a demo;
  upgrade to the $7/mo plan to keep it always-warm.
- **Postgres free tier is 90 days.** Set a calendar reminder. To migrate off,
  dump with `pg_dump` and restore into Neon / Supabase / etc.
- **Email is required for real events.** Emailed director/coach links are
  bearer credentials, so in production (`NODE_ENV=production`) their bodies are
  redacted from server logs by default. Set `SMTP_URL` and `MAIL_FROM` to
  deliver them. In development (no `SMTP_URL`), emails print to the console as
  before; set `REDACT_EMAIL_LOGS=0` to bring log printing back in production.
- **Lost or leaked director link?** `pnpm --filter @openmat/api director-link
  <slug>` mints a new link *and revokes every previous director link* for the
  event — that rotation is the remediation path for a compromised link. The
  public recovery form issues fresh links without invalidating old ones.
- Push alerts work out of the box: the API creates its web push
  (VAPID) keys on first use and keeps them in the database. To manage the
  keys yourself, set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
- **Database migrations run automatically** each time the API starts, so a
  fresh database gets its tables on the first deploy.

## How the web app finds the API

- Render service addresses are first-come. `openmat-api.onrender.com` belongs
  to someone else, so our API is **`https://openmat-api-0rjq.onrender.com`**.
- The web build reads the API address from **`apps/web/.env.production`**
  (committed). Change it there if the API's address ever changes, then push.
- The API always allows requests from the official web app
  (`https://openmat-web.onrender.com`) and from `PUBLIC_BASE_URL`; extra origins
  go in `CORS_ORIGIN` (see `apps/api/src/config.ts`).
- Env var changes in `render.yaml` didn't reach the already-created services,
  which is why these values live in code now.

## Going custom-domain later

Once you own a domain, add it in Render for both services, then update
`apps/web/.env.production` (if the API's address changes) and
`OFFICIAL_WEB_ORIGINS` in `apps/api/src/config.ts` (for the web address).
