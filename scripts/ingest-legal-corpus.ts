// Reproducible ingestion of the legal-context RAG corpus.
//
// Fetches current Illinois landlord-tenant statutes (ilga.gov), the Urbana
// Landlord-Tenant Ordinance and Champaign rental-related municipal code
// (Municode API), and UIUC Off-Campus Community Living tenant guidance, then
// chunks each source at the statute/ordinance-section level with citations,
// snapshots everything to data/legal-corpus/corpus.json, and upserts into the
// legal_chunks table.
//
// Usage:
//   npm run ingest:legal                  # fetch sources + write snapshot + load DB
//   npm run ingest:legal -- --dry-run     # fetch + snapshot only, no DB writes
//   npm run ingest:legal -- --from-snapshot  # load DB from existing snapshot, no fetching
//
// Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (loaded via
// `node --env-file=.env.local`). Re-run whenever the underlying law changes —
// e.g. P.A. 103-831 repealed the Retaliatory Eviction Act (765 ILCS 720) and
// replaced it with the Landlord Retaliation Act (765 ILCS 721) in 2025.
import { createClient } from "@supabase/supabase-js";
import { mkdir, writeFile, readFile } from "fs/promises";
import { resolve } from "path";

type Jurisdiction = "illinois" | "urbana" | "champaign" | "uiuc";

type CorpusChunk = {
  source_id: string;
  source_title: string;
  jurisdiction: Jurisdiction;
  citation: string;
  section: string | null;
  heading: string | null;
  url: string;
  content: string;
  topics: string[];
  chunk_index: number;
};

const SNAPSHOT_PATH = resolve(process.cwd(), "data/legal-corpus/corpus.json");
const MAX_CHUNK_CHARS = 1800;

const USER_AGENT =
  "lease-beaver-ingest/1.0 (UIUC student tenant-rights app; corpus of public law)";

// ---------------------------------------------------------------------------
// Source registry
// ---------------------------------------------------------------------------

const ILCS_ACTS = [
  { actId: 2201, cite: "765 ILCS 705", title: "Landlord and Tenant Act" },
  { actId: 2202, cite: "765 ILCS 710", title: "Security Deposit Return Act" },
  { actId: 2203, cite: "765 ILCS 715", title: "Security Deposit Interest Act" },
  { actId: 2605, cite: "765 ILCS 742", title: "Residential Tenants' Right to Repair Act" },
  { actId: 4532, cite: "765 ILCS 721", title: "Landlord Retaliation Act" },
];

// Individual sections outside the core acts that answer common student questions.
// 735 ILCS 5/9-213.1 is THE Illinois authority on re-rental: a landlord charging
// rent for the rest of the term must take reasonable steps to re-rent the unit.
const ILCS_EXTRA_SECTIONS = [
  {
    url: "https://www.ilga.gov/Documents/legislation/ilcs/documents/073500050K9-213.1.htm",
    cite: "735 ILCS 5/9-213.1",
    title: "Code of Civil Procedure — Landlord's duty to mitigate damages",
    heading: "Duty of landlord to mitigate damages",
  },
];

const MUNICODE_SOURCES = [
  {
    sourceId: "urbana-ch12.5",
    jurisdiction: "urbana" as Jurisdiction,
    citePrefix: "Urbana Code sec.",
    title: "Urbana Landlord-Tenant Ordinance (Ch. 12.5)",
    clientSlug: "urbana",
    productId: 11645,
    nodeIds: ["COOR_CH12.5LANARE"],
  },
  {
    sourceId: "champaign-ch22",
    jurisdiction: "champaign" as Jurisdiction,
    citePrefix: "Champaign Code sec.",
    title: "Champaign Property Code Enforcement & Maintenance (Ch. 22)",
    clientSlug: "champaign",
    productId: 10520,
    nodeIds: ["MUCO_CH22PRCOENPRMACO"],
  },
  {
    sourceId: "champaign-ch17-housing",
    jurisdiction: "champaign" as Jurisdiction,
    citePrefix: "Champaign Code sec.",
    title: "Champaign Human Rights — Housing Discrimination (Ch. 17 Art. V)",
    clientSlug: "champaign",
    productId: 10520,
    nodeIds: ["MUCO_CH17HURI_ARTVDIHOCOSP"],
  },
];

const OCCL_PAGES = [
  {
    sourceId: "uiuc-occl-rights",
    title: "UIUC Off-Campus Community Living — Tenant Rights",
    url: "https://occl.illinois.edu/rights-and-responsibilities/rights",
  },
  {
    sourceId: "uiuc-occl-ulto-summary",
    title: "UIUC Off-Campus Community Living — Urbana Landlord-Tenant Ordinance Summary",
    url: "https://occl.illinois.edu/rights-and-responsibilities/rights/summary",
  },
];

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

async function fetchText(url: string, accept = "text/html"): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: accept },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json() as Promise<T>;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&sect;/g, "§")
    .replace(/&mdash;|&ndash;/g, "—")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<\/(p|div|li|h\d|tr|td|table|blockquote)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Statutory vocabulary tags mirrored by the app's query-expansion layer; they
// live in the tsvector at weight A so topical queries rank the right sections.
const TOPIC_RULES: { topic: string; pattern: RegExp }[] = [
  { topic: "security deposit", pattern: /security deposit|deposit/i },
  { topic: "deductions", pattern: /deduct|itemiz|withhold|receipt/i },
  { topic: "interest", pattern: /interest/i },
  { topic: "habitability", pattern: /habitab|maintain|repair|condition|heat|plumbing|infestation|mold/i },
  { topic: "repair and deduct", pattern: /repair and deduct|deduct(ed|ion)? from (the )?rent/i },
  { topic: "entry", pattern: /right (of|to) access|enter the|entry|access to the/i },
  { topic: "notice", pattern: /notice/i },
  { topic: "termination", pattern: /terminat|abandon|vacate|surrender/i },
  { topic: "reletting", pattern: /relet|re-rent|mitigat|subsequent tenant/i },
  { topic: "sublease", pattern: /sublease|sublet|assign/i },
  { topic: "eviction", pattern: /evict|possession|lockout|lock out|forcible/i },
  { topic: "retaliation", pattern: /retaliat/i },
  { topic: "fees", pattern: /late (charge|fee)|fee|charge|penalt/i },
  { topic: "lease clauses", pattern: /rental agreement|lease provision|prohibited provision|waive|confess judgment/i },
  { topic: "discrimination", pattern: /discriminat|protected class|familial status/i },
  { topic: "renewal", pattern: /renew|nonrenewal|extension/i },
  { topic: "joint liability", pattern: /joint and several|cotenant/i },
];

function tagTopics(text: string): string[] {
  return TOPIC_RULES.filter((r) => r.pattern.test(text)).map((r) => r.topic).slice(0, 8);
}

/** Split long section text into <=MAX_CHUNK_CHARS pieces on paragraph, then sentence boundaries. */
function splitContent(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];
  const pieces: string[] = [];
  let current = "";
  const paragraphs = text.split(/\n\n+/);
  for (const para of paragraphs) {
    const units = para.length > MAX_CHUNK_CHARS ? para.split(/(?<=[.;])\s+/) : [para];
    for (const unit of units) {
      if (current && current.length + unit.length + 2 > MAX_CHUNK_CHARS) {
        pieces.push(current.trim());
        current = unit;
      } else {
        current = current ? `${current} ${unit}` : unit;
      }
    }
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces;
}

function toChunks(
  base: Omit<CorpusChunk, "content" | "topics" | "chunk_index">,
  content: string
): CorpusChunk[] {
  return splitContent(content).map((piece, i) => ({
    ...base,
    content: piece,
    topics: tagTopics(`${base.heading ?? ""} ${piece}`),
    chunk_index: i,
  }));
}

// ---------------------------------------------------------------------------
// ILCS (ilga.gov) — statutes
// ---------------------------------------------------------------------------

async function ingestIlcsAct(act: (typeof ILCS_ACTS)[number]): Promise<CorpusChunk[]> {
  const url = `https://www.ilga.gov/Legislation/ILCS/Articles?ActID=${act.actId}&ChapterID=62&Print=True`;
  const text = htmlToText(await fetchText(url));

  if (!text.includes(act.cite)) {
    throw new Error(`Fetched ActID ${act.actId} but it does not mention ${act.cite} — source layout may have changed`);
  }
  if (/\brepealed by\b/i.test(text.slice(0, 2000)) && text.length < 3000) {
    console.warn(`  !! ${act.cite} appears to be repealed — skipping. Update the source registry.`);
    return [];
  }

  // Sections are delimited by markers like "(765 ILCS 710/1)". Article-heading
  // markers like "(765 ILCS 705/Art. I heading)" are skipped.
  const escapedCite = act.cite.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const marker = new RegExp(`\\((${escapedCite}\\/[^)\\s]+)\\)`, "g");
  const parts = text.split(marker);

  const chunks: CorpusChunk[] = [];
  // parts = [preamble, citation1, body1, citation2, body2, ...]
  for (let i = 1; i < parts.length - 1; i += 2) {
    const citation = parts[i];
    // ilga.gov renders "Sec." / number / heading on separate lines; statutes read
    // fine as flowing text, so collapse all whitespace runs.
    const body = parts[i + 1].trim().replace(/\s+/g, " ");
    if (!body || body.length < 40) continue;

    const headingMatch = body.match(/Sec\.?\s*[\d.a-zA-Z-]+\.?\s*([^.]{3,140})\./);
    const heading = headingMatch?.[1]?.trim() || null;
    const section = citation.split("/")[1] ?? null;

    chunks.push(
      ...toChunks(
        {
          source_id: `ilcs-${act.cite.replace(/\s+/g, "-").toLowerCase()}`,
          source_title: act.title,
          jurisdiction: "illinois",
          citation,
          section,
          heading,
          url,
        },
        body
      )
    );
  }

  if (chunks.length === 0) throw new Error(`No sections parsed for ${act.cite} at ${url}`);
  return chunks;
}

async function ingestIlcsExtraSection(src: (typeof ILCS_EXTRA_SECTIONS)[number]): Promise<CorpusChunk[]> {
  const text = htmlToText(await fetchText(src.url)).replace(/\s+/g, " ");
  const marker = `(${src.cite})`;
  const idx = text.indexOf(marker);
  if (idx === -1) throw new Error(`${src.cite} marker not found at ${src.url}`);
  const body = text.slice(idx + marker.length).trim();
  if (body.length < 40) throw new Error(`Empty body for ${src.cite}`);

  return toChunks(
    {
      source_id: `ilcs-${src.cite.replace(/[\s/]+/g, "-").toLowerCase()}`,
      source_title: src.title,
      jurisdiction: "illinois",
      citation: src.cite,
      section: src.cite.split("/").pop() ?? null,
      heading: src.heading,
      url: src.url,
    },
    body
  );
}

// ---------------------------------------------------------------------------
// Municode API — Urbana Ch. 12.5, Champaign Ch. 22 & Ch. 17 Art. V
// ---------------------------------------------------------------------------

type MunicodeDoc = { Id: string; Title: string; Content: string };

// Matches "Sec. 12.5-1. - Purpose." / "Sec. 22-304-18.3. - ..." / "Sec 22-502.5. - ..."
// but not plural reserved ranges like "Secs. 22-7—22-9. - Reserved."
const SECTION_TITLE_RE = /^Sec\.?\s+([\d][\d.\-]*[A-Za-z]?)\.?\s*-\s*(.+?)\.?$/;

// Large chapters return doc titles with empty Content at the chapter node; the text
// lives in smaller "chunk groups". Descend into TOC children until content appears.
async function collectMunicodeDocs(
  jobId: number,
  productId: number,
  nodeId: string,
  out: Map<string, MunicodeDoc>,
  depth = 0
): Promise<void> {
  const content = await fetchJson<{ Docs: MunicodeDoc[] }>(
    `https://api.municode.com/CodesContent?jobId=${jobId}&nodeId=${nodeId}&productId=${productId}`
  );
  const docs = content.Docs ?? [];

  for (const doc of docs) {
    if ((doc.Content ?? "").trim() && !out.has(doc.Id)) out.set(doc.Id, doc);
  }

  const hasEmptySections = docs.some(
    (d) => SECTION_TITLE_RE.test(d.Title) && !(d.Content ?? "").trim()
  );
  if (hasEmptySections && depth < 4) {
    const children = await fetchJson<{ Id: string }[]>(
      `https://api.municode.com/codesToc/children?jobId=${jobId}&nodeId=${nodeId}&productId=${productId}`
    );
    for (const child of children ?? []) {
      await collectMunicodeDocs(jobId, productId, child.Id, out, depth + 1);
    }
  }
}

async function ingestMunicode(src: (typeof MUNICODE_SOURCES)[number]): Promise<CorpusChunk[]> {
  const job = await fetchJson<{ Id: number }>(`https://api.municode.com/Jobs/latest/${src.productId}`);
  const docs = new Map<string, MunicodeDoc>();
  for (const nodeId of src.nodeIds) {
    await collectMunicodeDocs(job.Id, src.productId, nodeId, docs);
  }

  const chunks: CorpusChunk[] = [];
  for (const doc of docs.values()) {
    // Only ingest numbered sections; chapter/article headers carry no operative text.
    const secMatch = doc.Title.match(SECTION_TITLE_RE);
    if (!secMatch) continue;
    const section = secMatch[1].replace(/\.+$/, "");

    const body = htmlToText(doc.Content ?? "");
    if (body.length < 40) continue;

    chunks.push(
      ...toChunks(
        {
          source_id: src.sourceId,
          source_title: src.title,
          jurisdiction: src.jurisdiction,
          citation: `${src.citePrefix} ${section}`,
          section,
          heading: secMatch[2].trim(),
          url: `https://library.municode.com/il/${src.clientSlug}/codes/code_of_ordinances?nodeId=${doc.Id}`,
        },
        body
      )
    );
  }

  if (chunks.length === 0) throw new Error(`No sections parsed for ${src.sourceId}`);
  return chunks;
}

// ---------------------------------------------------------------------------
// UIUC OCCL guidance pages
// ---------------------------------------------------------------------------

async function ingestOcclPage(page: (typeof OCCL_PAGES)[number]): Promise<CorpusChunk[]> {
  const html = await fetchText(page.url);

  // Split the page into topic blocks on h2/h3 headings.
  const headingRe = /<h([23])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const blocks: { heading: string; html: string }[] = [];
  let match: RegExpExecArray | null;
  let last: { heading: string; start: number } | null = null;

  while ((match = headingRe.exec(html)) !== null) {
    if (last) blocks.push({ heading: last.heading, html: html.slice(last.start, match.index) });
    last = { heading: htmlToText(match[2]), start: headingRe.lastIndex };
  }
  if (last) blocks.push({ heading: last.heading, html: html.slice(last.start) });

  const chunks: CorpusChunk[] = [];
  for (const block of blocks) {
    const body = htmlToText(block.html);
    if (body.length < 120 || /^(footer|related|contact|breadcrumb|search|menu|navigation|quick links)/i.test(block.heading)) continue;

    chunks.push(
      ...toChunks(
        {
          source_id: page.sourceId,
          source_title: page.title,
          jurisdiction: "uiuc",
          citation: `UIUC OCCL: ${block.heading.slice(0, 80)}`,
          section: null,
          heading: block.heading.slice(0, 140),
          url: page.url,
        },
        body
      )
    );
  }

  if (chunks.length === 0) throw new Error(`No content blocks parsed from ${page.url}`);
  return chunks;
}

// ---------------------------------------------------------------------------
// Snapshot + database load
// ---------------------------------------------------------------------------

/** Same citation can appear in multiple blocks (e.g. repeated OCCL headings); make chunk_index globally unique per citation. */
function renumberChunks(chunks: CorpusChunk[]) {
  const counters = new Map<string, number>();
  for (const c of chunks) {
    const key = `${c.source_id}|${c.citation}`;
    const n = counters.get(key) ?? 0;
    c.chunk_index = n;
    counters.set(key, n + 1);
  }
}

async function loadIntoDatabase(chunks: CorpusChunk[]) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (run via `node --env-file=.env.local`)");
  }
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

  const sourceIds = [...new Set(chunks.map((c) => c.source_id))];
  const { error: delError } = await supabase.from("legal_chunks").delete().in("source_id", sourceIds);
  if (delError) throw new Error(`Failed to clear existing chunks: ${delError.message}`);

  for (let i = 0; i < chunks.length; i += 100) {
    const batch = chunks.slice(i, i + 100);
    const { error } = await supabase.from("legal_chunks").insert(batch);
    if (error) throw new Error(`Insert failed at batch ${i / 100}: ${error.message}`);
  }

  console.log(`Loaded ${chunks.length} chunks across ${sourceIds.length} sources into legal_chunks.`);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const fromSnapshot = process.argv.includes("--from-snapshot");

  let chunks: CorpusChunk[];

  if (fromSnapshot) {
    const snapshot = JSON.parse(await readFile(SNAPSHOT_PATH, "utf8"));
    chunks = snapshot.chunks;
    renumberChunks(chunks);
    console.log(`Loaded ${chunks.length} chunks from snapshot (fetched ${snapshot.fetchedAt}).`);
  } else {
    chunks = [];
    for (const act of ILCS_ACTS) {
      console.log(`Fetching ${act.cite} — ${act.title}...`);
      const c = await ingestIlcsAct(act);
      console.log(`  ${c.length} chunks`);
      chunks.push(...c);
    }
    for (const src of ILCS_EXTRA_SECTIONS) {
      console.log(`Fetching ${src.cite} — ${src.title}...`);
      const c = await ingestIlcsExtraSection(src);
      console.log(`  ${c.length} chunks`);
      chunks.push(...c);
    }
    for (const src of MUNICODE_SOURCES) {
      console.log(`Fetching ${src.title}...`);
      const c = await ingestMunicode(src);
      console.log(`  ${c.length} chunks`);
      chunks.push(...c);
    }
    for (const page of OCCL_PAGES) {
      console.log(`Fetching ${page.title}...`);
      const c = await ingestOcclPage(page);
      console.log(`  ${c.length} chunks`);
      chunks.push(...c);
    }

    renumberChunks(chunks);
    await mkdir(resolve(process.cwd(), "data/legal-corpus"), { recursive: true });
    await writeFile(
      SNAPSHOT_PATH,
      JSON.stringify({ fetchedAt: new Date().toISOString(), chunkCount: chunks.length, chunks }, null, 1)
    );
    console.log(`Snapshot written to ${SNAPSHOT_PATH} (${chunks.length} chunks).`);
  }

  if (dryRun) {
    console.log("Dry run — skipping database load.");
    return;
  }
  await loadIntoDatabase(chunks);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
