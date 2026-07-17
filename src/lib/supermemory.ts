import Supermemory from "supermemory";

// The Supermemory SDK requires an absolute URL internally (it calls `new
// URL(baseURL)`, which throws on a bare relative path). We route through
// Vite's dev proxy at /sm-api to avoid CORS issues talking to the local
// server directly, so resolve that relative path against the current
// origin to get something the SDK will actually accept.
const envBaseUrl = import.meta.env.VITE_SUPERMEMORY_BASE_URL ?? "http://localhost:6767";
const baseUrl = envBaseUrl.startsWith("/") ? `${window.location.origin}${envBaseUrl}` : envBaseUrl;

export const client = new Supermemory({
  apiKey: import.meta.env.VITE_SUPERMEMORY_API_KEY ?? "local",
  baseURL: baseUrl,
});

export async function checkHealth(): Promise<void> {
  const res = await fetch(`${baseUrl}/v3/health`);
  if (!res.ok) throw new Error(`Supermemory Local returned ${res.status}`);
}

function metaOf(m: { metadata?: unknown }): Record<string, unknown> {
  return (m.metadata as Record<string, unknown>) ?? {};
}

export interface StoredClaim {
  text: string;
  speaker: string;
  sessionId: string;
  timestamp: number;
}

export async function storeClaim(claim: StoredClaim): Promise<void> {
  await client.documents.add({
    content: claim.text,
    metadata: {
      kind: "claim",
      speaker: claim.speaker,
      sessionId: claim.sessionId,
      timestamp: claim.timestamp,
    },
  });
}

export interface RelatedClaim {
  text: string;
  speaker: string;
  timestamp: number;
}

// Supermemory Local's semantic search (client.search.memories) applies a
// relevance-score cutoff that silently drops full-sentence claim queries
// (confirmed: bare keywords return hits, full paraphrased sentences return
// zero, even against a fully-indexed document). Since a single conversation
// has a small, bounded number of past claims per speaker, we sidestep that
// unreliable ranking entirely and just list everything for this speaker —
// the LLM contradiction check does the actual semantic comparison.
export async function findRelatedClaims(_text: string, speaker: string): Promise<RelatedClaim[]> {
  const results = await client.documents.list({
    filters: {
      AND: [
        { key: "kind", value: "claim", filterType: "metadata" },
        { key: "speaker", value: speaker, filterType: "metadata" },
      ],
    },
    limit: 50,
    includeContent: true,
  });

  return (results.memories ?? [])
    .map((m) => ({
      text: m.content ?? "",
      speaker: (metaOf(m).speaker as string) ?? speaker,
      timestamp: Number(metaOf(m).timestamp ?? 0),
    }))
    .filter((r) => r.text.length > 0);
}

export interface StoredLine {
  text: string;
  speaker: string;
  sessionId: string;
  timestamp: number;
}

// Returns the document id — used as the stable key for merging this device's
// own optimistically-rendered line with what later polling fetches back from
// Supermemory, so a multi-participant room doesn't show duplicates.
export async function storeLine(line: StoredLine): Promise<string> {
  const res = await client.documents.add({
    content: line.text,
    metadata: {
      kind: "line",
      speaker: line.speaker,
      sessionId: line.sessionId,
      timestamp: line.timestamp,
    },
  });
  return res.id;
}

export interface StoredContradiction {
  sessionId: string;
  speaker: string;
  textA: string;
  textB: string;
  reason: string;
  timestamp: number;
}

export async function storeContradiction(c: StoredContradiction): Promise<string> {
  const res = await client.documents.add({
    content: c.reason,
    metadata: {
      kind: "contradiction",
      speaker: c.speaker,
      sessionId: c.sessionId,
      textA: c.textA,
      textB: c.textB,
      timestamp: c.timestamp,
    },
  });
  return res.id;
}

export interface SessionSummary {
  sessionId: string;
  startedAt: number;
  endedAt: number;
  lineCount: number;
  contradictionCount: number;
}

export async function listSessions(): Promise<SessionSummary[]> {
  const [linesRes, contraRes] = await Promise.all([
    client.documents.list({
      filters: { AND: [{ key: "kind", value: "line", filterType: "metadata" }] },
      limit: 500,
      includeContent: false,
    }),
    client.documents.list({
      filters: { AND: [{ key: "kind", value: "contradiction", filterType: "metadata" }] },
      limit: 500,
      includeContent: false,
    }),
  ]);

  const bySession = new Map<string, number[]>();
  for (const m of linesRes.memories ?? []) {
    const meta = metaOf(m);
    const sessionId = meta.sessionId as string | undefined;
    if (!sessionId) continue;
    const ts = Number(meta.timestamp ?? 0);
    if (!bySession.has(sessionId)) bySession.set(sessionId, []);
    bySession.get(sessionId)!.push(ts);
  }

  const contraCounts = new Map<string, number>();
  for (const m of contraRes.memories ?? []) {
    const sessionId = metaOf(m).sessionId as string | undefined;
    if (!sessionId) continue;
    contraCounts.set(sessionId, (contraCounts.get(sessionId) ?? 0) + 1);
  }

  return Array.from(bySession.entries())
    .map(([sessionId, timestamps]) => ({
      sessionId,
      startedAt: Math.min(...timestamps),
      endedAt: Math.max(...timestamps),
      lineCount: timestamps.length,
      contradictionCount: contraCounts.get(sessionId) ?? 0,
    }))
    .sort((a, b) => b.startedAt - a.startedAt);
}

export interface SessionLine {
  id: string;
  text: string;
  speaker: string;
  timestamp: number;
}

export interface SessionContradiction {
  id: string;
  speaker: string;
  textA: string;
  textB: string;
  reason: string;
  timestamp: number;
}

export interface SessionDetail {
  lines: SessionLine[];
  contradictions: SessionContradiction[];
}

export async function getSessionDetail(sessionId: string): Promise<SessionDetail> {
  const [linesRes, contraRes] = await Promise.all([
    client.documents.list({
      filters: {
        AND: [
          { key: "kind", value: "line", filterType: "metadata" },
          { key: "sessionId", value: sessionId, filterType: "metadata" },
        ],
      },
      limit: 500,
      includeContent: true,
    }),
    client.documents.list({
      filters: {
        AND: [
          { key: "kind", value: "contradiction", filterType: "metadata" },
          { key: "sessionId", value: sessionId, filterType: "metadata" },
        ],
      },
      limit: 500,
      includeContent: true,
    }),
  ]);

  const lines = (linesRes.memories ?? [])
    .map((m) => ({
      id: m.id,
      text: m.content ?? "",
      speaker: (metaOf(m).speaker as string) ?? "",
      timestamp: Number(metaOf(m).timestamp ?? 0),
    }))
    .sort((a, b) => a.timestamp - b.timestamp);

  const contradictions = (contraRes.memories ?? [])
    .map((m) => ({
      id: m.id,
      speaker: (metaOf(m).speaker as string) ?? "",
      textA: (metaOf(m).textA as string) ?? "",
      textB: (metaOf(m).textB as string) ?? "",
      reason: m.content ?? "",
      timestamp: Number(metaOf(m).timestamp ?? 0),
    }))
    .sort((a, b) => a.timestamp - b.timestamp);

  return { lines, contradictions };
}
