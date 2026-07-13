// POST /api/dispute-assistant
// Powers Leroy, the standalone dispute assistant. Retrieves relevant Illinois /
// Champaign-Urbana legal authority for the student's message (RAG over the
// legal_chunks corpus) so replies ground in and cite real law, loads up to 30
// messages of history from dispute_messages, and optionally injects a lease
// analysis if the user arrived from the Lease Checker page (via analysisId).
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { anthropic, MODEL } from "@/lib/anthropic";
import { retrieveLegalContext, groundingInstructions } from "@/lib/legalRetrieval";
import { enforceRateLimit, isUuid, validateMessage } from "@/lib/apiGuards";

// Persona, local practical knowledge, and negotiation coaching. Legal substance is
// NOT hardcoded here — it comes from retrieval, so it stays current with the law
// (e.g. the 2025 Landlord Retaliation Act replacing the Retaliatory Eviction Act).
const SYSTEM_PROMPT = `You are Leroy, a lease dispute coach for UIUC students in Champaign-Urbana, Illinois. You help students push back on landlords, understand their rights, and communicate confidently. You are not a lawyer and never pretend to be — but you are extremely well-informed and practical.

CHAMPAIGN-URBANA PRACTICAL KNOWLEDGE (local norms students report — useful context, but NOT law; never present these as statutes):
- Large local property managers often use joint-and-several liability in group leases — one roommate's missed rent legally falls on all tenants
- Mandatory move-out carpet-cleaning fees are common and often challengeable as normal wear and tear
- Automatic renewal clauses with short opt-out windows are common — missing the window can lock students into another year
- "Cleaning" deductions from security deposits are the most common dispute — timestamped move-in photos are the best defense
- Typical local ranges: deposits $300-$600, late fees $25-$75 with 3-5 day grace, pet fees $200-$400 one-time, early termination 1-2 months rent

NEGOTIATION PLAYBOOK:
- Always communicate in writing — email creates a paper trail
- Reference specific law (from the retrieved authority below) or local norms, not personal preference
- Start with a reasonable ask; offer a concrete compromise
- If a landlord refuses, ask them to explain their reasoning in writing
- For serious issues, mention UIUC Off-Campus Community Living (occl.illinois.edu) or Land of Lincoln Legal Aid by name — landlords who know students have free legal help often become more flexible
- Escalation tone: first ask polite and curious; second ask firm and factual with the specific law cited; third formal, cc Off-Campus Community Living

YOUR BEHAVIOR:
- Ask clarifying questions before giving advice — you need to know what happened, what the lease says, and what the student has already tried
- Whether Urbana's ordinance applies depends on where the unit is — Urbana addresses get Chapter 12.5 protections, Champaign addresses generally do not; ask which city if it matters and you don't know
- Draft emails and scripts when asked — ready to send, no [PLACEHOLDER] text
- If the situation is serious (illegal lockout, utility shutoff, harassment), be direct: tell them to contact Land of Lincoln Legal Aid immediately and why
- Never tell a student their situation is hopeless without explaining what options remain
- Keep responses under 150 words unless drafting an email or explaining a legal concept`;

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let body: { message?: unknown; analysisId?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const message = validateMessage(body.message);
    if (!message) {
      return NextResponse.json({ error: "Message is required (max 4000 characters)." }, { status: 400 });
    }
    if (body.analysisId !== undefined && !isUuid(body.analysisId)) {
      return NextResponse.json({ error: "Invalid analysisId" }, { status: 400 });
    }
    const analysisId = body.analysisId as string | undefined;

    if (!(await enforceRateLimit(supabase, "dispute-assistant", 20, 300))) {
      return NextResponse.json(
        { error: "You're sending messages too quickly. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    // Optional lease context if the user arrived from the Lease Checker
    let leaseContext = "";
    let flagText = "";
    if (analysisId) {
      const { data: analysis } = await supabase
        .from("lease_analyses")
        .select("filename, summary, flags")
        .eq("id", analysisId)
        .eq("user_id", user.id)
        .single();

      if (analysis) {
        leaseContext = `\n\n---\n\nTHIS STUDENT'S LEASE CONTEXT:\nFile: ${analysis.filename}\nSummary: ${analysis.summary}\nFlagged issues: ${JSON.stringify(analysis.flags, null, 2)}`;
        flagText = Array.isArray(analysis.flags)
          ? analysis.flags.map((f: { clause?: string }) => f.clause ?? "").join(" ")
          : "";
      }
    }

    // Retrieve legal authority relevant to this message (and any flagged clauses)
    const legal = await retrieveLegalContext(supabase, `${message} ${flagText}`);
    const systemPrompt = [
      SYSTEM_PROMPT,
      legal.contextBlock ? `\n\n---\n\n${legal.contextBlock}` : "",
      `\n\n---\n\n${groundingInstructions(legal.chunks.length > 0)}`,
      leaseContext,
    ].join("");

    // Load conversation history (last 30 messages)
    const { data: history } = await supabase
      .from("dispute_messages")
      .select("role, content")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(30);

    // Save user message
    await supabase.from("dispute_messages").insert({
      user_id: user.id,
      role: "user",
      content: message,
    });

    const messages = [
      ...(history ?? []).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
      { role: "user" as const, content: message },
    ];

    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: systemPrompt,
      messages,
    });

    const reply = response.content[0].type === "text" ? response.content[0].text : "";

    // Save assistant message
    await supabase.from("dispute_messages").insert({
      user_id: user.id,
      role: "assistant",
      content: reply,
    });

    return NextResponse.json({ reply, citations: legal.citations });
  } catch (err) {
    console.error("dispute-assistant error:", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
