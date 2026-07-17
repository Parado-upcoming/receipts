const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const FAST_MODEL = "llama-3.1-8b-instant";
const REASONING_MODEL = "llama-3.3-70b-versatile";

async function generate(prompt: string, system: string, model: string): Promise<string> {
  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${import.meta.env.VITE_GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) throw new Error(`Groq request failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}

export interface ExtractedClaim {
  text: string;
}

const EXTRACT_SYSTEM = `You extract atomic claims from a single line of spoken conversation.

Extract a claim for ANY statement about what the speaker did, didn't do, has, doesn't have, wants, wanted, said, believes, or is/was — including simple, casual, everyday statements. Do not restrict this to big or formal facts; ordinary statements like "I bought bread" or "I didn't want milk" absolutely count.

Rules:
- Only extract from direct statements/assertions the speaker makes about themself. NEVER extract a claim from a question, even a leading or loaded question ("Did you buy bread while you went out?" contains no assertion by the speaker — extract nothing from it).
- Skip greetings and pure filler ("um", "yeah", "okay").
- If the line expresses one single fact, return exactly ONE claim for it. Do NOT return multiple paraphrases or reworded variants of the same fact — pick the single clearest phrasing.
- Rewrite each claim as a short, self-contained, third-person statement — resolve "I"/"you" using the Speaker label given in the input.

Examples:
Input: Speaker: 2 / Transcript chunk: "I didn't want to get a pack of milk."
Output: {"claims": ["Speaker 2 did not want to get a pack of milk."]}

Input: Speaker: 1 / Transcript chunk: "Did you buy bread while you went out yesterday?"
Output: {"claims": []}

Input: Speaker: 2 / Transcript chunk: "Yeah, sounds good."
Output: {"claims": []}

Input: Speaker: 2 / Transcript chunk: "I bought bread yesterday."
Output: {"claims": ["Speaker 2 bought bread yesterday."]}

Return ONLY the JSON: {"claims": ["claim 1", "claim 2"]} where each claim is a plain string, not an object.`;

function asClaimString(c: unknown): string | null {
  if (typeof c === "string") return c.trim();
  if (c && typeof c === "object" && typeof (c as any).text === "string") return (c as any).text.trim();
  return null;
}

export async function extractClaims(speaker: string, text: string): Promise<ExtractedClaim[]> {
  const raw = await generate(`Speaker: ${speaker}\nTranscript chunk: "${text}"`, EXTRACT_SYSTEM, FAST_MODEL);
  try {
    const parsed = JSON.parse(raw);
    const claims: unknown[] = Array.isArray(parsed.claims) ? parsed.claims : [];
    return claims
      .map(asClaimString)
      .filter((c): c is string => Boolean(c && c.length > 0))
      .map((c) => ({ text: c }));
  } catch {
    return [];
  }
}

export interface ContradictionResult {
  contradicts: boolean;
  explanation: string;
}

const CONTRADICTION_SYSTEM = `You judge whether a NEW claim contradicts a PAST claim made by the same person.
Think about logical implications, not just surface wording. A claim can contradict another by direct negation OR by implication — e.g. "I spent two weeks in Paris" logically implies "I have been to Paris," which contradicts "I have never been to Paris in my life." Treat implied facts as asserted facts.
A contradiction means the two statements cannot both be true, or represent a clear reversal of a stated position (not just a topic change, elaboration, or unrelated new information).
Reason step by step internally, then return ONLY the final JSON: {"contradicts": true|false, "explanation": "short reason, one sentence"}.`;

export async function checkContradiction(
  newClaim: string,
  pastClaim: string,
): Promise<ContradictionResult> {
  const raw = await generate(
    `PAST claim: "${pastClaim}"\nNEW claim: "${newClaim}"`,
    CONTRADICTION_SYSTEM,
    REASONING_MODEL,
  );
  try {
    const parsed = JSON.parse(raw);
    return {
      contradicts: Boolean(parsed.contradicts),
      explanation: typeof parsed.explanation === "string" ? parsed.explanation : "",
    };
  } catch {
    return { contradicts: false, explanation: "" };
  }
}
