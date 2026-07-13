// Legal-context retrieval for the RAG pipeline. Queries the legal_chunks table
// (Illinois statutes, Urbana/Champaign ordinances, UIUC tenant guidance) via the
// search_legal_chunks Postgres full-text function, with a domain synonym layer to
// bridge the gap between how students talk ("mold", "kicked out") and how statutes
// are worded ("habitability", "eviction").
import type { SupabaseClient } from "@supabase/supabase-js";

export type LegalChunk = {
  id: string;
  source_title: string;
  jurisdiction: "illinois" | "urbana" | "champaign" | "uiuc";
  citation: string;
  heading: string | null;
  url: string;
  content: string;
  rank: number;
};

export type LegalContext = {
  chunks: LegalChunk[];
  /** Prompt-ready block of retrieved law with citations; empty string when nothing relevant found. */
  contextBlock: string;
  /** Deduped citations for surfacing in the UI/API response. */
  citations: { citation: string; title: string; url: string }[];
};

const JURISDICTION_LABELS: Record<LegalChunk["jurisdiction"], string> = {
  illinois: "Illinois state law",
  urbana: "City of Urbana ordinance",
  champaign: "City of Champaign ordinance",
  uiuc: "UIUC tenant guidance",
};

// Student phrasing → statutory vocabulary. Matched groups are OR-ed into the
// fallback query so lexical search still hits the right sections.
const TOPIC_EXPANSIONS: { pattern: RegExp; terms: string[] }[] = [
  {
    pattern: /deposit|deduct|itemiz|move[- ]?out charge|cleaning charge/i,
    terms: ['"security deposit"', "deduction", "itemized", "refund", "interest"],
  },
  {
    pattern: /mold|mildew|leak|heat(ing)?|plumbing|pest|roach|bedbug|broken|unsafe|repair|maintain/i,
    terms: ["habitability", "repair", "maintenance", '"repair and deduct"', "condition"],
  },
  {
    pattern: /enter(ed|ing)?|entry|came in|showed up|showing|privacy|inspect/i,
    terms: ["entry", "access", "privacy"],
  },
  {
    pattern: /break(ing)? (the |my )?lease|early terminat|move out early|re-?rent|re-?let|sublease|sublet/i,
    terms: ["termination", "reletting", "mitigation", "sublease", "abandonment"],
  },
  {
    pattern: /late fee|fee|charge|fine|penalt/i,
    terms: ["fee", "charge", "penalty"],
  },
  {
    pattern: /evict|kick(ed)? (me |us )?out|lock(ed)? out|chang(e|ed|ing).{0,12}locks?|locks?.{0,12}chang|shut off|utilities cut|self[- ]help/i,
    terms: ["eviction", "lockout", "possession", "unlawful"],
  },
  {
    pattern: /retaliat|revenge|punish(ing)? me|complain/i,
    terms: ["retaliation", "complaint"],
  },
  {
    pattern: /roommate|joint|several/i,
    terms: ['"joint and several"', "cotenant", "liability"],
  },
  {
    pattern: /renew|auto[- ]?renew/i,
    terms: ["renewal", "nonrenewal", "extension"],
  },
];

const STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "what", "when", "where", "how",
  "can", "could", "should", "would", "will", "have", "has", "had", "was", "were",
  "are", "is", "be", "been", "being", "they", "them", "their", "there", "about",
  "does", "did", "not", "but", "you", "your", "our", "out", "get", "got", "just",
  "from", "into", "than", "then", "them", "some", "any", "all", "its", "it's",
  "landlord", "tenant", "apartment", "unit", "lease", "renter", // too common in this corpus to discriminate
]);

/** Keep the most salient words of a free-text message for the primary search pass. */
function extractKeywords(text: string, max = 8): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9$ -]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOPWORDS.has(w));
  // Preserve first-seen order, dedupe.
  return [...new Set(words)].slice(0, max);
}

function expandTopics(text: string): string[] {
  const terms = new Set<string>();
  for (const { pattern, terms: expansion } of TOPIC_EXPANSIONS) {
    if (pattern.test(text)) expansion.forEach((t) => terms.add(t));
  }
  return [...terms];
}

async function runSearch(
  supabase: SupabaseClient,
  query: string,
  matchCount: number
): Promise<LegalChunk[]> {
  if (!query.trim()) return [];
  const { data, error } = await supabase.rpc("search_legal_chunks", {
    query,
    match_count: matchCount,
  });
  if (error) {
    // Retrieval is an enhancement — never fail the request over it.
    console.error("legal retrieval error:", error.message);
    return [];
  }
  return (data ?? []) as LegalChunk[];
}

/**
 * Retrieval strategy: when the message matches a known legal topic, run a single
 * synonym-expanded OR query — topic tags are indexed at weight A, so the on-point
 * statute/ordinance sections outrank incidental keyword matches. For messages with
 * no recognized topic, try the user's own keywords with AND semantics first, then
 * fall back to OR. Returns an empty context rather than throwing when nothing
 * relevant is found or the DB errors.
 */
export async function retrieveLegalContext(
  supabase: SupabaseClient,
  text: string,
  { matchCount = 6 }: { matchCount?: number } = {}
): Promise<LegalContext> {
  const keywords = extractKeywords(text);
  const expansions = expandTopics(text);

  let chunks: LegalChunk[];
  if (expansions.length > 0) {
    // Expansions only — raw conversational words ("city", "told") let long
    // enforcement sections out-rank the on-point statute.
    chunks = await runSearch(supabase, expansions.join(" OR "), matchCount);
  } else {
    chunks = await runSearch(supabase, keywords.join(" "), matchCount);
    if (chunks.length < 2) {
      const fallback = await runSearch(supabase, keywords.join(" OR "), matchCount);
      const seen = new Set(chunks.map((c) => c.id));
      chunks = [...chunks, ...fallback.filter((c) => !seen.has(c.id))].slice(0, matchCount);
    }
  }

  return buildContext(chunks);
}

/** Retrieval for lease analysis: search per flagged topic and merge, so context covers the whole lease. */
export async function retrieveLegalContextForTopics(
  supabase: SupabaseClient,
  topics: string[],
  { perTopic = 3, total = 10 }: { perTopic?: number; total?: number } = {}
): Promise<LegalContext> {
  const merged = new Map<string, LegalChunk>();
  for (const topic of topics.slice(0, 6)) {
    const expanded = [...new Set([...extractKeywords(topic, 4), ...expandTopics(topic)])];
    const chunks = await runSearch(supabase, expanded.join(" OR "), perTopic);
    for (const chunk of chunks) {
      const existing = merged.get(chunk.id);
      if (!existing || chunk.rank > existing.rank) merged.set(chunk.id, chunk);
    }
    if (merged.size >= total) break;
  }
  const chunks = [...merged.values()].sort((a, b) => b.rank - a.rank).slice(0, total);
  return buildContext(chunks);
}

function buildContext(chunks: LegalChunk[]): LegalContext {
  if (chunks.length === 0) {
    return { chunks: [], contextBlock: "", citations: [] };
  }

  const seenCitations = new Set<string>();
  const citations = chunks
    .filter((c) => {
      if (seenCitations.has(c.citation)) return false;
      seenCitations.add(c.citation);
      return true;
    })
    .map((c) => ({ citation: c.citation, title: c.source_title, url: c.url }));

  const body = chunks
    .map((c, i) => {
      const heading = c.heading ? ` — ${c.heading}` : "";
      return `[${i + 1}] ${c.citation}${heading} (${JURISDICTION_LABELS[c.jurisdiction]}, ${c.source_title})\n${c.content.slice(0, 1500)}`;
    })
    .join("\n\n");

  const contextBlock = `RETRIEVED LEGAL AUTHORITY (Illinois / Champaign-Urbana — cite these by their citation string when you rely on them):\n\n${body}`;

  return { chunks, contextBlock, citations };
}

/**
 * Shared prompt rules for grounding. Appended to system prompts alongside the
 * context block; also defines behavior when retrieval found nothing.
 */
export function groundingInstructions(hasContext: boolean): string {
  if (!hasContext) {
    return `No specific legal authority was retrieved for this request. Do NOT invent statute numbers or ordinance citations. Give practical guidance, say plainly that you're not citing a specific law for it, and point the student to the Off-Campus Community Living office (UIUC) or Land of Lincoln Legal Aid for authoritative help.`;
  }
  return `When your answer relies on the law, cite the specific authority from the RETRIEVED LEGAL AUTHORITY block by its citation string (e.g. "765 ILCS 710/1" or "Urbana Code sec. 12.5-105"). Quote the operative language briefly where it helps. If the retrieved authority does not actually cover the student's situation, say so instead of stretching it — and never cite a statute that is not in the block above.`;
}
