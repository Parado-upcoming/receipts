import { useEffect, useState } from "react";
import {
  listSessions,
  getSessionDetail,
  type SessionSummary,
  type SessionDetail,
} from "./lib/supermemory";
import { colorForName } from "./lib/room";

function speakerLabel(speaker: string): string {
  return speaker;
}

function speakerBg(speaker: string): string {
  return colorForName(speaker);
}

function speakerChipDigit(speaker: string): string {
  return speaker.slice(0, 1).toUpperCase();
}

function fmtDate(ts: number): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDuration(startedAt: number, endedAt: number): string {
  const secs = Math.max(0, Math.round((endedAt - startedAt) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${s}s`;
}

export default function SessionsView() {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    listSessions()
      .then(setSessions)
      .catch((err) => {
        console.error("Failed to load sessions:", err);
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    setDetail(null);
    setDetailError(null);
    getSessionDetail(selected)
      .then(setDetail)
      .catch((err) => {
        console.error("Failed to load session detail:", err);
        setDetailError(err instanceof Error ? err.message : String(err));
      });
  }, [selected]);

  if (selected) {
    return (
      <main className="relative mx-auto max-w-[1400px] px-8 pt-8 pb-24 md:px-14">
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="microlabel mb-6 inline-flex items-center gap-2"
        >
          ← Back to sessions
        </button>

        {detailError && (
          <p className="text-[13px]" style={{ color: "var(--color-alert)" }}>
            Failed to load session: {detailError}
          </p>
        )}

        {!detail && !detailError && <p className="microlabel">Loading session…</p>}

        {detail && (
          <div className="grid grid-cols-1 gap-0 md:grid-cols-12">
            <section className="md:col-span-8 md:pr-10">
              <div className="mb-6 flex items-baseline justify-between">
                <span className="microlabel">Transcript</span>
                <span className="microlabel">{detail.lines.length.toString().padStart(2, "0")} lines</span>
              </div>
              {detail.lines.length === 0 ? (
                <p className="text-[15px] text-[color:var(--color-muted-foreground)]">
                  No transcript lines recorded for this session.
                </p>
              ) : (
                <ul>
                  {detail.lines.map((line, i) => (
                    <li key={i} className="border-t border-[color:var(--color-rule)] py-5">
                      <div className="flex items-start gap-5">
                        <span
                          className="mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[3px] text-[12px] font-semibold text-white"
                          style={{ backgroundColor: speakerBg(line.speaker), fontFamily: "var(--font-mono)" }}
                        >
                          {speakerChipDigit(line.speaker)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-3">
                            <span className="microlabel">{speakerLabel(line.speaker)}</span>
                            <span
                              className="text-[10px] tracking-[0.15em] text-[color:var(--color-muted-foreground)]"
                              style={{ fontFamily: "var(--font-mono)" }}
                            >
                              {new Date(line.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                                second: "2-digit",
                              })}
                            </span>
                          </div>
                          <p className="mt-2 text-[15px] leading-[1.6]">{line.text}</p>
                        </div>
                      </div>
                    </li>
                  ))}
                  <li className="border-t border-[color:var(--color-rule)]" />
                </ul>
              )}
            </section>

            <aside className="md:col-span-4 md:border-l md:border-[color:var(--color-rule)] md:pl-10">
              <div className="mb-6 flex items-baseline justify-between">
                <span className="microlabel">Contradictions</span>
                <span className="microlabel">
                  {detail.contradictions.length.toString().padStart(2, "0")} caught
                </span>
              </div>
              {detail.contradictions.length === 0 ? (
                <p className="text-[15px] leading-[1.6] text-[color:var(--color-muted-foreground)]">
                  None caught in this session.
                </p>
              ) : (
                <ul className="space-y-6">
                  {detail.contradictions.map((c, i) => (
                    <li key={i}>
                      <article
                        className="relative bg-white pl-5 pr-5 py-5"
                        style={{ borderLeft: "4px solid var(--color-alert)", borderRadius: 2 }}
                      >
                        <header className="mb-4 flex items-center gap-3">
                          <span
                            className="inline-flex h-5 w-5 items-center justify-center text-[11px] font-bold text-white"
                            style={{ backgroundColor: "var(--color-alert)", borderRadius: 2 }}
                            aria-hidden
                          >
                            !
                          </span>
                          <span
                            className="text-[11px] font-semibold uppercase tracking-[0.2em]"
                            style={{ color: "var(--color-alert)" }}
                          >
                            {speakerLabel(c.speaker)} contradicted themselves
                          </span>
                        </header>
                        <p className="mb-4 text-[13px] font-medium leading-[1.5]">{c.reason}</p>
                        <div className="space-y-2">
                          <p className="text-[13px] leading-[1.55] italic">"{c.textA}"</p>
                          <div className="microlabel">vs.</div>
                          <p className="text-[13px] leading-[1.55] italic">"{c.textB}"</p>
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        )}
      </main>
    );
  }

  return (
    <main className="relative mx-auto max-w-[1400px] px-8 pt-8 pb-24 md:px-14">
      <div className="mb-6 flex items-baseline justify-between">
        <span className="microlabel">Past sessions</span>
        <span className="microlabel">
          {sessions ? `${sessions.length.toString().padStart(2, "0")} total` : ""}
        </span>
      </div>

      {error && (
        <p className="text-[13px]" style={{ color: "var(--color-alert)" }}>
          Failed to load sessions: {error}
        </p>
      )}

      {!sessions && !error && <p className="microlabel">Loading sessions…</p>}

      {sessions && sessions.length === 0 && (
        <p className="text-[15px] leading-[1.6] text-[color:var(--color-muted-foreground)]">
          No past sessions yet — recorded conversations will show up here, kept locally forever by
          Supermemory.
        </p>
      )}

      {sessions && sessions.length > 0 && (
        <ul>
          {sessions.map((s) => (
            <li key={s.sessionId} className="border-t border-[color:var(--color-rule)] py-5">
              <button
                type="button"
                onClick={() => setSelected(s.sessionId)}
                className="flex w-full flex-wrap items-center justify-between gap-3 text-left"
              >
                <div>
                  <p className="text-[15px] font-medium leading-[1.5]">{fmtDate(s.startedAt)}</p>
                  <p className="microlabel mt-1">
                    {fmtDuration(s.startedAt, s.endedAt)} · {s.lineCount} lines
                  </p>
                </div>
                <span
                  className="text-[11px] font-semibold uppercase tracking-[0.2em]"
                  style={{ color: s.contradictionCount > 0 ? "var(--color-alert)" : "var(--color-muted-foreground)" }}
                >
                  {s.contradictionCount} caught
                </span>
              </button>
            </li>
          ))}
          <li className="border-t border-[color:var(--color-rule)]" />
        </ul>
      )}
    </main>
  );
}
