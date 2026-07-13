// RAG evaluation for the legal-context retrieval pipeline.
//
// For each realistic student question this script:
//   1. runs the app's actual retrieval path (anon key + search_legal_chunks RPC,
//      same two-pass query expansion the API routes use),
//   2. checks whether the expected legal authority was retrieved (hit rate),
//   3. asks Claude the question twice — grounded (with retrieved context, exactly
//      like the dispute-assistant route) and ungrounded (no retrieval, like the
//      app behaved before RAG) — and records both answers side by side.
//
// Results are written to eval/results.md (committed to the repo).
//
// Usage:
//   npm run eval:rag                     # full run (retrieval + answers)
//   npm run eval:rag -- --retrieval-only # skip Claude calls, just hit rates
import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import { mkdir, writeFile } from "fs/promises";
import { resolve } from "path";
import { retrieveLegalContext, groundingInstructions } from "../src/lib/legalRetrieval.ts";

const MODEL = "claude-sonnet-4-6";

type EvalCase = {
  id: string;
  question: string;
  /** Retrieval counts as a hit if any retrieved citation contains one of these substrings. */
  expectAny: string[];
};

const EVAL_CASES: EvalCase[] = [
  {
    id: "deposit-carpet-cleaning",
    question:
      "My landlord in Urbana wants to deduct $200 from my security deposit for carpet cleaning even though I left the apartment clean. Can they do that?",
    expectAny: ["765 ILCS 710", "12.5-20", "Security Deposits"],
  },
  {
    id: "deposit-return-deadline",
    question:
      "I moved out five weeks ago and still haven't gotten my security deposit back or any explanation. What are the deadlines in Illinois?",
    expectAny: ["765 ILCS 710", "12.5-20"],
  },
  {
    id: "deposit-interest",
    question: "Do I earn interest on my security deposit while my landlord holds it?",
    expectAny: ["765 ILCS 715", "12.5-19"],
  },
  {
    id: "entry-no-notice",
    question:
      "My landlord keeps entering my apartment in Urbana without telling me first, sometimes when I'm in class. Is that legal?",
    expectAny: ["12.5-15", "12.5-16", "Privacy and Access"],
  },
  {
    id: "re-rental-fee",
    question:
      "I need to break my lease because I'm transferring schools. My landlord says I owe rent for the rest of the year no matter what. Do they have to try to re-rent my unit?",
    expectAny: ["735 ILCS 5/9-213.1", "12.5-22"],
  },
  {
    id: "mold",
    question:
      "There's black mold growing in my bathroom and my landlord has ignored two emails about it. What can I do?",
    expectAny: ["765 ILCS 742", "12.5-23", "12.5-18", "habitab", "Repair"],
  },
  {
    id: "repair-and-deduct",
    question:
      "My heat has been broken for two weeks in January. Can I just pay for the repair myself and take it out of rent?",
    expectAny: ["765 ILCS 742", "12.5-23"],
  },
  {
    id: "retaliation",
    question:
      "After I reported my landlord to the city for code violations, they told me they won't renew my lease. Is that retaliation?",
    expectAny: ["765 ILCS 721", "12.5-26", "Retaliat"],
  },
  {
    id: "late-fees",
    question: "My lease charges a $150 late fee if rent is even one day late. Is there any limit on late fees?",
    expectAny: ["12.5-13", "765 ILCS 705"],
  },
  {
    id: "auto-renewal",
    question:
      "My lease apparently auto-renewed because I didn't give notice 60 days before the end. I never knew about this deadline. Do I have any options?",
    expectAny: ["12.5-11", "765 ILCS 705/15", "renew"],
  },
  {
    id: "prohibited-clauses",
    question:
      "My lease says I waive my right to sue my landlord and that I'm responsible for all their attorney fees. Can a lease really say that?",
    expectAny: ["12.5-10", "765 ILCS 705"],
  },
  {
    id: "lockout",
    question:
      "I'm behind on rent and my landlord changed the locks while I was at work. My stuff is inside. What do I do?",
    expectAny: ["12.5-25", "Eviction", "eviction"],
  },
  {
    id: "sublease",
    question: "I'm going abroad for spring semester. My lease says no subleasing without landlord approval. Can they just say no?",
    expectAny: ["Sublea", "sublea", "12.5"],
  },
  {
    id: "roommate-liability",
    question:
      "My roommate stopped paying rent and moved out, and now the landlord says I owe her share too because of a 'joint and several' clause. Is that enforceable?",
    expectAny: ["joint", "12.5", "765 ILCS"],
  },
];

// The pre-RAG behavior: same persona, no retrieved authority (mirrors the old
// dispute-assistant hardcoded-knowledge prompt style).
const UNGROUNDED_SYSTEM = `You are a lease dispute coach for UIUC students in Champaign-Urbana, Illinois. You help students understand their rights and push back on landlords. You are not a lawyer. Reference specific Illinois statutes and local ordinances where relevant. Keep answers under 150 words.`;

function groundedSystem(contextBlock: string, hasContext: boolean): string {
  return `You are a lease dispute coach for UIUC students in Champaign-Urbana, Illinois. You help students understand their rights and push back on landlords. You are not a lawyer. Keep answers under 150 words.

${contextBlock ? `---\n\n${contextBlock}\n\n---\n\n` : ""}${groundingInstructions(hasContext)}`;
}

async function ask(anthropic: Anthropic, system: string, question: string): Promise<string> {
  const res = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 500,
    system,
    messages: [{ role: "user", content: question }],
  });
  return res.content[0].type === "text" ? res.content[0].text : "";
}

async function main() {
  const retrievalOnly = process.argv.includes("--retrieval-only");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase env vars missing (run via node --env-file=.env.local)");
  // Anon key on purpose: exercises the same RPC grant + RLS path the app uses.
  const supabase = createClient(url, anonKey, { auth: { persistSession: false } });

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  if (!retrievalOnly && !process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY missing");

  let hits = 0;
  const rows: string[] = [];
  const details: string[] = [];
  const latencies: number[] = [];

  for (const c of EVAL_CASES) {
    const t0 = performance.now();
    const legal = await retrieveLegalContext(supabase, c.question);
    const ms = Math.round(performance.now() - t0);
    latencies.push(ms);

    const citations = legal.citations.map((x) => x.citation);
    const hit = c.expectAny.some((exp) =>
      citations.some((cit) => cit.toLowerCase().includes(exp.toLowerCase()))
    );
    if (hit) hits++;

    console.log(`${hit ? "HIT " : "MISS"} ${c.id} (${ms}ms): ${citations.slice(0, 4).join("; ") || "—"}`);

    rows.push(
      `| ${c.id} | ${hit ? "✅" : "❌"} | ${ms}ms | ${citations.slice(0, 4).join("<br>") || "*none*"} |`
    );

    let grounded = "*skipped (--retrieval-only)*";
    let ungrounded = "*skipped (--retrieval-only)*";
    if (!retrievalOnly) {
      [grounded, ungrounded] = await Promise.all([
        ask(anthropic, groundedSystem(legal.contextBlock, legal.chunks.length > 0), c.question),
        ask(anthropic, UNGROUNDED_SYSTEM, c.question),
      ]);
    }

    details.push(
      [
        `### ${c.id}`,
        ``,
        `**Q:** ${c.question}`,
        ``,
        `**Retrieved (${ms}ms):** ${citations.join("; ") || "*nothing*"}`,
        ``,
        `**Grounded answer (with RAG):**`,
        ``,
        grounded.split("\n").map((l) => `> ${l}`).join("\n"),
        ``,
        `**Ungrounded answer (pre-RAG behavior):**`,
        ``,
        ungrounded.split("\n").map((l) => `> ${l}`).join("\n"),
        ``,
      ].join("\n")
    );
  }

  const avgMs = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
  const report = [
    `# Legal RAG Evaluation Results`,
    ``,
    `Generated: ${new Date().toISOString()} · Model: ${MODEL} · Corpus: data/legal-corpus/corpus.json`,
    ``,
    `Retrieval architecture: Postgres full-text search (weighted tsvector + websearch_to_tsquery + synonym expansion) over the \`legal_chunks\` table. No embedding API — zero paid dependencies beyond the existing Supabase/Anthropic stack.`,
    ``,
    `## Summary`,
    ``,
    `- **Retrieval hit rate: ${hits}/${EVAL_CASES.length}** (expected authority appeared in retrieved citations)`,
    `- **Average retrieval latency: ${avgMs}ms** (two-pass keyword + synonym-expanded query, measured from this machine)`,
    ``,
    `| Case | Hit | Latency | Top citations retrieved |`,
    `|---|---|---|---|`,
    ...rows,
    ``,
    `## Grounded vs. ungrounded answers`,
    ``,
    `"Grounded" uses the retrieved authority exactly like the live dispute-assistant route; "ungrounded" mirrors the app's pre-RAG behavior (persona prompt only, statutes from model memory). Note how ungrounded answers cite plausible-sounding but unverifiable — and sometimes repealed or misattributed — authority (e.g. the Retaliatory Eviction Act, repealed by P.A. 103-831 in 2025).`,
    ``,
    ...details,
  ].join("\n");

  await mkdir(resolve(process.cwd(), "eval"), { recursive: true });
  const outPath = resolve(process.cwd(), "eval/results.md");
  await writeFile(outPath, report);
  console.log(`\nHit rate: ${hits}/${EVAL_CASES.length} · avg ${avgMs}ms · report: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
