# Lease Beaver

Lease Beaver is a rent and lease helper we built for UIUC students living around Champaign-Urbana. We kept running into the same problem: leases are long, rent prices are hard to judge, and unfair charges can be really hard to push back on when you do not know what is normal.

The app gives renters a better starting point. You can check a lease for suspicious or unfair clauses, compare your rent against nearby listings, and get help thinking through disputes before paying a charge or accepting a landlord's explanation at face value.

## Features

- **Lease Checker**: Upload a lease PDF and get plain-English notes on suspicious clauses, unfair terms, confusing language, hidden fees, and things worth asking about before signing — with citations to the specific Illinois statute or local ordinance a clause may conflict with.
- **Rent Fairness Check**: Enter your rent, bedroom count, and location to see how your price stacks up against nearby Champaign-Urbana listings.
- **Dispute Assistant**: Talk through problems like unfair charges, deposit deductions, repairs, landlord entry, fees, and lease terms. Answers ground in retrieved law and show which authority was consulted.
- **Student accounts**: Sign in, come back later, and keep your lease checks tied to your own dashboard.

## Legal-context RAG

All three AI endpoints (lease analysis, dispute assistant, lease chat) retrieve relevant law before calling Claude, and answers cite what was retrieved:

- **Corpus** (500 section-level chunks, 11 sources, in `data/legal-corpus/corpus.json` and the `legal_chunks` table):
  - Illinois statutes from ilga.gov: 765 ILCS 705 (Landlord and Tenant Act), 765 ILCS 710 (Security Deposit Return Act), 765 ILCS 715 (Security Deposit Interest Act), 765 ILCS 742 (Residential Tenants' Right to Repair Act), 765 ILCS 721 (Landlord Retaliation Act, effective 2025), and 735 ILCS 5/9-213.1 (landlord's duty to mitigate).
  - Urbana Landlord-Tenant Ordinance (city code Chapter 12.5) and Champaign Municipal Code rental provisions (Chapter 22 property maintenance; Chapter 17 Article V housing discrimination), both via the Municode API.
  - UIUC Off-Campus Community Living tenant-rights guidance (occl.illinois.edu).
- **Retrieval**: Postgres full-text search inside the existing Supabase database — a weighted tsvector (citations/headings/topic tags above body text) queried through `websearch_to_tsquery` with a domain synonym layer that maps student phrasing ("mold", "changed the locks") to statutory vocabulary ("habitability", "unlawful eviction"). No embedding API and no additional paid vendors; measured retrieval latency is ~50–150 ms. See `src/lib/legalRetrieval.ts`.
- **Grounding**: prompts instruct Claude to cite only retrieved authority and to say plainly when no specific law was found. Citations are returned by the API and rendered in the UI.
- **Re-ingestion when laws change**: `npm run ingest:legal` re-fetches every source, rebuilds the snapshot, and reloads the table (`--dry-run` and `--from-snapshot` flags available). This matters: the Retaliatory Eviction Act (765 ILCS 720) cited in many older guides was repealed by P.A. 103-831 and replaced by 765 ILCS 721.
- **Evals**: `npm run eval:rag` runs 14 realistic questions (deposit deductions, entry, re-rental fees, mold, lockouts, …), reports the retrieval hit rate, and records grounded vs. ungrounded answers side by side. Current results: **14/14 retrieval hits**, in [`eval/results.md`](eval/results.md).

## Tech Stack

- Next.js 16 App Router
- React 19
- Tailwind CSS 4
- Supabase for auth, saved lease analyses, the legal corpus (Postgres FTS), and API rate limiting
- Anthropic Claude API for lease analysis and dispute chat
- Papa Parse for working with the local Champaign-Urbana rental dataset

## Getting Started

Install dependencies (Node 22.6+ required; scripts use Node's native TypeScript support):

```bash
npm install
```

Create a `.env.local` file with:

```bash
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key   # server-side only: used by the ingestion script
ANTHROPIC_API_KEY=your_anthropic_api_key
```

Apply the Supabase migrations in `supabase/migrations/`, load the legal corpus, then run the app:

```bash
npm run ingest:legal
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Available Scripts

```bash
npm run dev           # dev server
npm run build         # production build
npm run start         # serve production build
npm run lint          # eslint
npm run ingest:legal  # fetch + chunk + load the legal corpus (--dry-run, --from-snapshot)
npm run eval:rag      # retrieval hit rates + grounded vs ungrounded answers (--retrieval-only)
```

## Key Routes

- `/` - public landing page
- `/signup` and `/login` - authentication
- `/dashboard` - signed-in product hub
- `/analyze` - lease upload and analysis
- `/compare` - rent fairness checker
- `/rent-check` - redirects to the rent fairness checker
- `/dispute-assistant` - lease dispute chat

## Security notes

- Row-level security is enabled on every table; the legal corpus is world-readable (it is public law) and writable only via the service role.
- The service-role key is used only by `scripts/ingest-legal-corpus.ts` (run locally/CI) — no app code imports it.
- All AI routes require a signed-in user, validate input, and are rate limited per user via a `security definer` Postgres function (`check_rate_limit`), so limits hold across serverless instances.

## Rental Data

Rent comparisons come from `uiuc_rentals_clean.csv`, a cleaned local dataset of Champaign-Urbana listings. The matching logic lives in `src/lib/compareListings.ts`, and the rent fairness form/map live in `src/app/compare/CompareForm.tsx`.

## Deployment

See [`DEPLOY.md`](DEPLOY.md) for the Vercel + Supabase checklist.

## Notes

The Beaver logo lives at `public/beaver.png` and is used across the landing page, dashboard, lease checker, and rent fairness page.
