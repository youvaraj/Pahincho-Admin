# Pahincho Admin

Internal admin dashboard: signups, items posted, transactions, wishlist, and open
claims. Served at `https://www.pahincho.com/admin` (Firebase Hosting rewrite → Cloud Run
in **pahincho-web**).

**Phase 1–2 (current):** list/detail reads and mutations (points adjust, wishlist
delete, admin claims + comments) use **Supabase** (service role). Login still
uses Firebase Google + `ADMIN_EMAILS` session cookies. Set
`ADMIN_DATA_BACKEND=firebase` only as an escape hatch. Users list excludes
anonymous guest profiles (empty email) — those stay under Guests via Supabase
Auth (`is_anonymous`) plus `guest_sessions` for city/searches. App disputes (penalties / disputed
requests & transactions) also read from Supabase.

## 1. Local setup

1. Copy `.env.example` to `.env.local` and fill in:
   - `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (same project as the RN app).
   - `ADMIN_DATA_BACKEND=supabase` (default).
   - Firebase Admin credentials (`FIREBASE_*`) for Google sign-in.
   - `ADMIN_EMAILS`: comma-separated allowlist.
2. Firebase Console → Authentication → Google enabled; authorize `localhost` and
   `www.pahincho.com`.
3. `npm install && npm run dev`, then visit `http://localhost:3000/admin`.

## 2. How auth + data work

- Client signs in with Google via the Firebase client SDK (`/login`).
- ID token → httpOnly session cookie (`/api/auth/session`) after `ADMIN_EMAILS` check.
- Dashboard routes call `requireAdmin()` (`src/lib/auth.ts`).
- Reads go through `src/lib/queries.ts` → `supabaseQueries.ts` (service role), not the
  browser. Never expose the service role key client-side.

## 3. Deploy to Cloud Run (in the pahincho-web GCP project)

Firebase Hosting rewrites to Cloud Run require the service to live in the *same*
Firebase/GCP project as the Hosting site — that's `pahincho-web`, not `pahincho-1a4d6`.
The app still reads/writes `pahincho-1a4d6`'s Firestore via the Admin SDK regardless of
which project it's deployed in — that's just a service-account credential, not a
deploy-location constraint.

Requires `gcloud` CLI authenticated against the `pahincho-web` GCP project
(`gcloud config set project pahincho-web`). From this repo:

```bash
gcloud run deploy pahincho-admin \
  --source . \
  --project pahincho-web \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars FIREBASE_PROJECT_ID=pahincho-1a4d6,ADMIN_EMAILS="you@pahincho.com" \
  --set-secrets FIREBASE_CLIENT_EMAIL=pahincho-admin-client-email:latest,FIREBASE_PRIVATE_KEY=pahincho-admin-private-key:latest
```

(`--allow-unauthenticated` is required so the Hosting rewrite can reach it — this is
safe because every route is still gated by `requireAdmin()`/the `ADMIN_EMAILS`
allowlist at the application layer. Store `FIREBASE_CLIENT_EMAIL`/`FIREBASE_PRIVATE_KEY`
in Secret Manager first — `gcloud secrets create pahincho-admin-private-key
--data-file=-` — rather than passing the private key as a plain `--set-env-vars` value.)

This builds the `Dockerfile` in this repo via Cloud Build and deploys it. Re-run the
same command to ship new versions.

## 4. Wire up www.pahincho.com/admin

In the **pahincho-web** repo, add a rewrite to `firebase.json` that forwards `/admin/**`
to the Cloud Run service — before the existing catch-all SPA rewrite (Firebase Hosting
matches rewrites in order, so the more specific one must come first):

```json
{
  "hosting": {
    "public": "build",
    "rewrites": [
      { "source": "/admin/**", "run": { "serviceId": "pahincho-admin", "region": "us-central1" } },
      { "source": "**", "destination": "/index.html" }
    ]
  }
}
```

Then from `pahincho-web`: `firebase deploy --only hosting --project pahincho-web`.
That's the only change needed there — no edits to its React code.

## 5. Extending

Query helpers live in `src/lib/queries.ts` (KPIs, user/item search, claims feed).
Add new collections/fields there rather than querying Firestore directly from pages,
so the admin-only Firestore access stays in one reviewable place.

## Architecture & operations docs

The system design, vendor register, data inventory, runbooks, and decision records for all Pahincho systems (app, website, admin) live in the app repo: [`youvaraj/Pahincho` → `docs/`](https://github.com/youvaraj/Pahincho/tree/feat/supabase-migration/docs). This system is described in `docs/design/10-web-and-admin.md`. Update it when this repo's architecture, auth, data access, or deploy process changes.
