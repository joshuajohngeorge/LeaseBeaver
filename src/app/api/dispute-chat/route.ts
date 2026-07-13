// POST /api/dispute-chat
// Inline chat tied to a specific lease analysis. Retrieves relevant legal
// authority for the question (RAG over legal_chunks), loads the flagged clauses
// and conversation history from Supabase, sends them to Claude, and saves both turns.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { anthropic, MODEL } from "@/lib/anthropic";
import { retrieveLegalContext, groundingInstructions } from "@/lib/legalRetrieval";
import { enforceRateLimit, isUuid, validateMessage } from "@/lib/apiGuards";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let body: { analysisId?: unknown; message?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const message = validateMessage(body.message);
    if (!isUuid(body.analysisId) || !message) {
      return NextResponse.json({ error: "Missing or invalid analysisId or message" }, { status: 400 });
    }
    const analysisId = body.analysisId;

    if (!(await enforceRateLimit(supabase, "dispute-chat", 30, 300))) {
      return NextResponse.json(
        { error: "You're sending messages too quickly. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    // Verify the analysis belongs to this user
    const { data: analysis, error: analysisErr } = await supabase
      .from("lease_analyses")
      .select("id, summary, flags")
      .eq("id", analysisId)
      .eq("user_id", user.id)
      .single();

    if (analysisErr || !analysis) {
      return NextResponse.json({ error: "Analysis not found" }, { status: 404 });
    }

    // Retrieve legal authority relevant to the question and the flagged clauses
    const flagText = Array.isArray(analysis.flags)
      ? analysis.flags.map((f: { clause?: string }) => f.clause ?? "").join(" ")
      : "";
    const legal = await retrieveLegalContext(supabase, `${message} ${flagText}`);

    // Fetch prior messages for context
    const { data: priorMessages } = await supabase
      .from("chat_messages")
      .select("role, content")
      .eq("analysis_id", analysisId)
      .order("created_at", { ascending: true });

    // Save user message
    await supabase.from("chat_messages").insert({
      analysis_id: analysisId,
      user_id: user.id,
      role: "user",
      content: message,
    });

    const history = (priorMessages ?? []).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const systemPrompt = `You are a tenant-rights assistant for Champaign-Urbana, Illinois.
The user's lease has been analyzed. Summary: ${analysis.summary}
Flagged issues: ${JSON.stringify(analysis.flags)}

${legal.contextBlock ? `---\n\n${legal.contextBlock}\n\n---\n\n` : ""}${groundingInstructions(legal.chunks.length > 0)}

Help the user understand their rights, draft dispute letters, or negotiate with their landlord.
Be concise, practical, and specific to Illinois and Champaign-Urbana law where relevant.`;

    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system: systemPrompt,
      messages: [
        ...history,
        { role: "user", content: message },
      ],
    });

    const reply = response.content[0].type === "text" ? response.content[0].text : "";

    // Save assistant message
    await supabase.from("chat_messages").insert({
      analysis_id: analysisId,
      user_id: user.id,
      role: "assistant",
      content: reply,
    });

    return NextResponse.json({ reply, citations: legal.citations });
  } catch (err) {
    console.error("dispute-chat error:", err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
