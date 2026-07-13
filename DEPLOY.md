# Deploy checklist — Vercel + Supabase

## 1. Supabase (one-time project setup)

- [ ] Create (or reuse) the Supabase project; note the project URL, anon key, and service-role key.
- [ ] Apply both migrations in order (SQL editor, `supabase db push`, or the Supabase MCP):
  - `supabase/migrations/202607010001_create_lease_tables.sql`
  - `supabase/migrations/202607120001_create_legal_chunks.sql`
- [ ] Load the legal corpus from your machine (uses the service-role key from `.env.local`):
  ```bash
  npm run ingest:legal
  ```
  Sanity check: `select count(*) from legal_chunks;` should be ~500.
- [ ] **Auth → Sign In / Up → enable "Leaked password protection"** (dashboard toggle; flagged by the security advisor, cannot be set via SQL).
- [ ] Auth → URL Configuration: set **Site URL** to your production domain and add `https://<your-domain>/auth/callback` to the redirect allow-list (password-reset emails link through it).
- [ ] Run the security advisor (Dashboard → Advisors) and confirm the only findings are the two intentional ones: `api_rate_limits` has RLS with no policies (locked down on purpose) and `check_rate_limit` executable by `authenticated` (by design — users can only rate-limit themselves).

## 2. Vercel

- [ ] Import the repo; framework preset **Next.js** (v16 — no special config needed; `next build` verified passing).
- [ ] Set environment variables (Production + Preview):
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `ANTHROPIC_API_KEY`
  - Do **NOT** set `SUPABASE_SERVICE_ROLE_KEY` on Vercel — no app code needs it; it is only for the local/CI ingestion script.
- [ ] Function region: pick the region closest to your Supabase project (us-east-1) to keep retrieval latency low.
- [ ] Deploy, then smoke-test on the production URL:
  - [ ] Sign up a fresh account; confirm email flow works.
  - [ ] `/analyze`: upload a lease PDF → summary + flags render, "Law consulted" chips appear.
  - [ ] `/dispute-assistant`: ask a deposit question → reply cites e.g. `765 ILCS 710/1` or `Urbana Code sec. 12.5-20` with citation chips.
  - [ ] `/compare`: run a rent check.
  - [ ] While signed out, `curl -X POST https://<domain>/api/dispute-assistant` → expect `401`.

## 3. Ongoing

- [ ] Re-run `npm run ingest:legal` when Illinois or local law changes (e.g. new Public Acts each January 1 / July 1). The script re-fetches ilga.gov, Municode, and OCCL and rebuilds the table idempotently.
- [ ] Re-run `npm run eval:rag` after re-ingestion; commit the refreshed `eval/results.md` and check the hit rate hasn't regressed.
- [ ] Free-tier Supabase projects pause after ~1 week of inactivity — either upgrade the project or wake it before move-in season traffic (a paused project makes every API route fail).
- [ ] Rate limits are per user per route (`analyze-lease`: 5/10 min, `dispute-assistant`: 20/5 min, `dispute-chat`: 30/5 min) — tune in the route files if needed.

## Known limits (intentional scope)

- Anthropic API costs are uncapped beyond per-user rate limits — set a spend alert on the Anthropic console.
- The Champaign-Urbana rental CSV is static; refresh `uiuc_rentals_clean.csv` for new listing data.
- Dispute-chat history stores plain text only; citation chips appear on live replies, not on reloaded history.
