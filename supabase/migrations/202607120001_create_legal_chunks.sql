-- Legal-context RAG storage: section-level chunks of Illinois landlord-tenant law,
-- Urbana/Champaign ordinances, and UIUC tenant guidance, searched via Postgres
-- full-text search (weighted tsvector + websearch_to_tsquery). No embeddings needed.

create table if not exists public.legal_chunks (
  id uuid primary key default gen_random_uuid(),
  source_id text not null,          -- stable slug, e.g. 'ilcs-765-710'
  source_title text not null,      -- e.g. 'Security Deposit Return Act'
  jurisdiction text not null check (jurisdiction in ('illinois', 'urbana', 'champaign', 'uiuc')),
  citation text not null,          -- e.g. '765 ILCS 710/1' or 'Urbana Code sec. 12.5-105'
  section text,                    -- bare section number within the act/ordinance
  heading text,                    -- section heading if the source provides one
  url text not null,               -- canonical public URL of the source
  content text not null,
  topics text[] not null default '{}',  -- e.g. '{deposit, deductions}' — boosts lexical recall
  chunk_index int not null default 0,   -- >0 when one section is split into multiple chunks
  ingested_at timestamptz not null default now(),
  unique (source_id, citation, chunk_index)
);

-- array_to_string is only STABLE, which Postgres rejects in generated columns;
-- this wrapper is safe to mark IMMUTABLE for text[] input.
create or replace function public.immutable_array_to_string(arr text[], sep text)
returns text
language sql
immutable
set search_path = ''
as $$ select array_to_string(arr, sep) $$;

-- Weighted search document: citations/headings/topics rank above body text so a
-- query like "765 ILCS 710" or "security deposit" surfaces the on-point section first.
alter table public.legal_chunks add column if not exists tsv tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(citation, '') || ' ' || coalesce(heading, '')), 'A') ||
    setweight(to_tsvector('english', public.immutable_array_to_string(topics, ' ')), 'A') ||
    setweight(to_tsvector('english', content), 'B')
  ) stored;

create index if not exists legal_chunks_tsv_idx on public.legal_chunks using gin (tsv);
create index if not exists legal_chunks_source_idx on public.legal_chunks (source_id);

alter table public.legal_chunks enable row level security;

-- Statutes and ordinances are public law; reads are open, writes only via the
-- service role (which bypasses RLS) from the ingestion script.
drop policy if exists "Anyone can read legal chunks" on public.legal_chunks;
create policy "Anyone can read legal chunks"
  on public.legal_chunks for select
  using (true);

-- Ranked full-text search. `query` accepts websearch syntax including OR, which the
-- app layer uses for synonym expansion (e.g. mold OR habitability OR repair).
create or replace function public.search_legal_chunks(
  query text,
  match_count int default 6
)
returns table (
  id uuid,
  source_title text,
  jurisdiction text,
  citation text,
  heading text,
  url text,
  content text,
  rank real
)
language sql
stable
set search_path = public
as $$
  select
    c.id,
    c.source_title,
    c.jurisdiction,
    c.citation,
    c.heading,
    c.url,
    c.content,
    ts_rank_cd(c.tsv, q) as rank
  from public.legal_chunks c,
       websearch_to_tsquery('english', query) q
  where c.tsv @@ q
  order by rank desc
  limit least(greatest(match_count, 1), 12);
$$;

revoke all on function public.search_legal_chunks(text, int) from public;
grant execute on function public.search_legal_chunks(text, int) to anon, authenticated, service_role;

-- Per-user fixed-window rate limiting for the AI API routes. No client access to the
-- table; routes call the security-definer function as the signed-in user.
create table if not exists public.api_rate_limits (
  user_id uuid not null,
  route text not null,
  window_start timestamptz not null default now(),
  count int not null default 1,
  primary key (user_id, route)
);

alter table public.api_rate_limits enable row level security;
-- No policies on purpose: only the definer function and service role touch this table.

create or replace function public.check_rate_limit(
  p_route text,
  p_max int,
  p_window_seconds int
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  now_ts timestamptz := now();
  new_count int;
begin
  if uid is null then
    return false;
  end if;

  insert into public.api_rate_limits as r (user_id, route, window_start, count)
  values (uid, p_route, now_ts, 1)
  on conflict (user_id, route) do update set
    count = case
      when r.window_start < now_ts - make_interval(secs => p_window_seconds) then 1
      else r.count + 1
    end,
    window_start = case
      when r.window_start < now_ts - make_interval(secs => p_window_seconds) then now_ts
      else r.window_start
    end
  returning r.count into new_count;

  return new_count <= p_max;
end;
$$;

revoke all on function public.check_rate_limit(text, int, int) from public;
-- Supabase default privileges grant execute to anon on new public functions; strip it explicitly.
revoke execute on function public.check_rate_limit(text, int, int) from anon;
grant execute on function public.check_rate_limit(text, int, int) to authenticated, service_role;
