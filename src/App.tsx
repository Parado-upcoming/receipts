import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { jsPDF } from "jspdf";
import { startMicCapture, type MicCapture } from "./lib/audio";
import { startDeepgramStream, type DeepgramStream, type TranscribedLine } from "./lib/deepgram";
import { extractClaims, checkContradiction } from "./lib/groq";
import { storeClaim, storeLine, storeContradiction, findRelatedClaims, getSessionDetail, checkHealth } from "./lib/supermemory";
import { colorForName, loadRoomMembership, saveRoomMembership, clearRoomMembership, type RoomMembership } from "./lib/room";
import SessionsView from "./SessionsView";
import RoomLobby from "./RoomLobby";

interface TranscriptLine {
  id: string;
  speaker: string;
  text: string;
  timestamp: number;
}

interface Contradiction {
  id: string;
  a: { lineId: string; speaker: string; text: string };
  b: { lineId: string; speaker: string; text: string };
  reason: string;
  timestamp: number;
}

function speakerLabel(name: string): string {
  return name;
}

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function mergeById<T extends { id: string; timestamp: number }>(existing: T[], fetched: T[]): T[] {
  const byId = new Map(existing.map((x) => [x.id, x]));
  for (const f of fetched) byId.set(f.id, f);
  return Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp);
}

const POLL_MS = 4000;

function App() {
  const [room, setRoom] = useState<RoomMembership | null>(() => loadRoomMembership());
  const [view, setView] = useState<"live" | "sessions">("live");
  const [recording, setRecording] = useState(false);
  const [muted, setMuted] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [contradictions, setContradictions] = useState<Contradiction[]>([]);
  const [processing, setProcessing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [copied, setCopied] = useState(false);

  const micRef = useRef<MicCapture | null>(null);
  const streamRef = useRef<DeepgramStream | null>(null);
  const frameHandlerRef = useRef<(pcm: Int16Array) => void>(() => {});
  const mutedRef = useRef(false);
  const tickRef = useRef<number | null>(null);
  const roomRef = useRef(room);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  // Every device in the room polls the shared Supermemory session and merges
  // it into local state by id — this is what makes the transcript feel
  // "live" across everyone's own devices without needing our own realtime
  // server: Supermemory Local IS the shared state.
  useEffect(() => {
    if (!room) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const detail = await getSessionDetail(room.roomCode);
        if (cancelled) return;
        setLines((prev) =>
          mergeById(
            prev,
            detail.lines.map((l) => ({ id: l.id, speaker: l.speaker, text: l.text, timestamp: l.timestamp })),
          ),
        );
        setContradictions((prev) =>
          mergeById(
            prev,
            detail.contradictions.map((c) => ({
              id: c.id,
              a: { lineId: "", speaker: c.speaker, text: c.textA },
              b: { lineId: "", speaker: c.speaker, text: c.textB },
              reason: c.reason,
              timestamp: c.timestamp,
            })),
          ),
        );
      } catch (err) {
        console.error("Room poll failed:", err);
      }
    };

    poll();
    const iv = window.setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(iv);
    };
  }, [room]);

  const handleLine = useCallback(async (dg: TranscribedLine) => {
    const currentRoom = roomRef.current;
    if (mutedRef.current || !dg.text || !currentRoom) return;

    const speaker = currentRoom.username;
    const text = dg.text;
    const timestamp = dg.timestamp;

    setProcessing(true);
    try {
      const lineId = await storeLine({ text, speaker, sessionId: currentRoom.roomCode, timestamp });
      setLines((prev) => mergeById(prev, [{ id: lineId, speaker, text, timestamp }]));

      const claims = await extractClaims(speaker, text);
      for (const claim of claims) {
        const related = await findRelatedClaims(claim.text, speaker);
        // Stop at the first match — multiple near-duplicate past claims about
        // the same fact would otherwise each fire their own alert for what's
        // really one underlying contradiction.
        for (const past of related) {
          const result = await checkContradiction(claim.text, past.text);
          if (result.contradicts) {
            const now = Date.now();
            const contradictionId = await storeContradiction({
              sessionId: currentRoom.roomCode,
              speaker,
              textA: past.text,
              textB: claim.text,
              reason: result.explanation,
              timestamp: now,
            });
            setContradictions((prev) =>
              mergeById(prev, [
                {
                  id: contradictionId,
                  a: { lineId, speaker, text: past.text },
                  b: { lineId, speaker, text: claim.text },
                  reason: result.explanation,
                  timestamp: now,
                },
              ]),
            );
            break;
          }
        }
        await storeClaim({
          text: claim.text,
          speaker,
          sessionId: currentRoom.roomCode,
          timestamp: Date.now(),
        });
      }
      setBackendError(null);
    } catch (err) {
      // Without this, a dead Supermemory/Groq connection fails every claim
      // silently — transcript keeps working (pure STT) while contradiction
      // detection quietly does nothing, with zero visible sign anything broke.
      console.error("Claim/contradiction pipeline failed:", err);
      setBackendError(err instanceof Error ? err.message : String(err));
    } finally {
      setProcessing(false);
    }
  }, []);

  const stopTicker = useCallback(() => {
    if (tickRef.current) window.clearInterval(tickRef.current);
    tickRef.current = null;
  }, []);

  const toggleRecording = useCallback(async () => {
    if (recording) {
      micRef.current?.stop();
      streamRef.current?.close();
      micRef.current = null;
      streamRef.current = null;
      frameHandlerRef.current = () => {};
      setRecording(false);
      stopTicker();
      return;
    }
    setMicError(null);
    setBackendError(null);
    try {
      await checkHealth();
    } catch (err) {
      console.error("Supermemory Local unreachable:", err);
      setBackendError(
        "Supermemory Local isn't reachable — contradictions won't be caught. Is `supermemory-server` running?",
      );
      return;
    }
    try {
      const mic = await startMicCapture((pcm) => frameHandlerRef.current(pcm));
      const stream = startDeepgramStream(mic.sampleRate, handleLine, (err) => {
        console.error("Deepgram stream error:", err);
        setMicError(err.message);
      });
      frameHandlerRef.current = stream.sendAudio;
      micRef.current = mic;
      streamRef.current = stream;
      setRecording(true);
      setElapsed(0);
      tickRef.current = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    } catch (err) {
      console.error("Mic capture failed:", err);
      setMicError(err instanceof Error ? err.message : String(err));
    }
  }, [recording, handleLine, stopTicker]);

  useEffect(() => () => stopTicker(), [stopTicker]);

  const enterRoom = useCallback((roomCode: string, username: string) => {
    const membership = { roomCode, username };
    saveRoomMembership(membership);
    setRoom(membership);
    setLines([]);
    setContradictions([]);
  }, []);

  const leaveRoom = useCallback(() => {
    micRef.current?.stop();
    streamRef.current?.close();
    micRef.current = null;
    streamRef.current = null;
    frameHandlerRef.current = () => {};
    setRecording(false);
    stopTicker();
    clearRoomMembership();
    setRoom(null);
    setLines([]);
    setContradictions([]);
  }, [stopTicker]);

  const copyRoomCode = useCallback(() => {
    if (!room) return;
    navigator.clipboard.writeText(room.roomCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [room]);

  const addMarker = useCallback(() => {
    if (!room) return;
    setLines((prev) => [
      ...prev,
      { id: crypto.randomUUID(), speaker: room.username, text: "— marker —", timestamp: Date.now() },
    ]);
  }, [room]);

  const mmss = useMemo(() => {
    const m = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const s = String(elapsed % 60).padStart(2, "0");
    return `${m}:${s}`;
  }, [elapsed]);

  if (!room) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-background text-foreground">
        <Spheres />
        <RoomLobby onEnter={enterRoom} />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-background text-foreground">
      <Spheres />

      {/* Header */}
      <header className="relative mx-auto max-w-[1400px] px-8 pt-10 pb-6 md:px-14 md:pt-14">
        <div className="flex items-start justify-between gap-8">
          <div>
            <span className="microlabel">A live conversation ledger — 2026</span>
            <h1
              className="mt-4 text-[64px] leading-[0.9] tracking-[-0.045em] md:text-[112px]"
              style={{ fontFamily: "var(--font-display)", fontWeight: 900 }}
            >
              receipts<span style={{ color: "var(--color-alert)" }}>.</span>
            </h1>
            <p className="mt-6 max-w-md text-[15px] leading-[1.6] text-[color:var(--color-muted-foreground)]">
              Everyone joins from their own device with their own mic — no diarization guesswork,
              no limit on speakers. Every contradiction caught the instant it happens.
            </p>
            {micError && (
              <p className="mt-4 max-w-md text-[13px] leading-[1.5]" style={{ color: "var(--color-alert)" }}>
                Mic error: {micError}
              </p>
            )}
            {backendError && (
              <p className="mt-4 max-w-md text-[13px] font-medium leading-[1.5]" style={{ color: "var(--color-alert)" }}>
                ⚠ {backendError}
              </p>
            )}
          </div>

          <div className="hidden flex-col items-end gap-3 md:flex">
            <nav className="flex items-center gap-6">
              <button
                type="button"
                className="microlabel"
                style={{ color: view === "live" ? "var(--color-foreground)" : undefined }}
                onClick={() => setView("live")}
              >
                Live
              </button>
              <button
                type="button"
                className="microlabel"
                style={{ color: view === "sessions" ? "var(--color-foreground)" : undefined }}
                onClick={() => setView("sessions")}
              >
                Sessions
              </button>
            </nav>
            <div className="flex items-center gap-2">
              <span
                className="text-[13px]"
                style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.1em" }}
              >
                Room {room.roomCode}
              </span>
              <button type="button" onClick={copyRoomCode} className="microlabel underline">
                {copied ? "Copied!" : "Copy"}
              </button>
              <button type="button" onClick={leaveRoom} className="microlabel underline">
                Leave
              </button>
            </div>
          </div>
        </div>

        <div
          className="pointer-events-none absolute right-4 top-24 hidden md:block"
          style={{ transform: "rotate(90deg)", transformOrigin: "right top" }}
        >
          <span className="microlabel">
            ROOM {room.roomCode} · {room.username}
          </span>
        </div>
      </header>

      {view === "sessions" ? (
        <SessionsView />
      ) : (
        <>
          {/* Control bar */}
          <section className="relative mx-auto max-w-[1400px] px-8 md:px-14">
            <hr className="rule-line" />
            <div className="flex flex-wrap items-center justify-between gap-6 py-6">
              <div className="flex items-center gap-6">
                <RecordButton recording={recording} onClick={toggleRecording} />
                <div className="flex items-center gap-3">
                  <span
                    className="inline-block h-2 w-2"
                    style={{
                      background: recording ? "var(--color-alert)" : "var(--color-muted-foreground)",
                      animation: recording ? "rec-blink 1.2s steps(2,end) infinite" : undefined,
                    }}
                  />
                  <span className="microlabel">
                    {recording ? "Recording" : "Idle"} · {mmss}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <IconButton label="Mute" glyph="M" active={muted} onClick={() => setMuted((m) => !m)} />
                <IconButton label="Marker" glyph="+" onClick={addMarker} disabled={!recording} />
                <IconButton
                  label="Export CSV"
                  glyph="CSV"
                  wide
                  onClick={() => exportCSV(lines, contradictions)}
                  disabled={lines.length === 0}
                />
                <IconButton
                  label="Export PDF"
                  glyph="PDF"
                  wide
                  onClick={() => exportPDF(lines, contradictions, mmss)}
                  disabled={lines.length === 0}
                />
              </div>
            </div>
            <hr className="rule-line" />
          </section>

          {/* Main grid */}
          <main className="relative mx-auto grid max-w-[1400px] grid-cols-1 gap-0 px-8 md:grid-cols-12 md:px-14">
            <section className="md:col-span-8 md:pr-10 md:pt-10 pt-8">
              <div className="mb-6 flex items-baseline justify-between">
                <span className="microlabel">Transcript</span>
                <span className="microlabel">{lines.length.toString().padStart(2, "0")} lines</span>
              </div>

              {lines.length === 0 ? (
                <div className="py-16">
                  <p
                    className="max-w-lg text-[28px] leading-[1.1] tracking-[-0.02em]"
                    style={{ fontFamily: "var(--font-display)", fontWeight: 800 }}
                  >
                    Press record. Watch the story write itself — and catch itself lying.
                  </p>
                  <p className="mt-6 microlabel">Press ⏺ to start contributing your voice</p>
                  {processing && <p className="mt-2 microlabel">checking receipts…</p>}
                </div>
              ) : (
                <ul>
                  {lines.map((line) => (
                    <li key={line.id} className="border-t border-[color:var(--color-rule)] py-5">
                      <div className="flex items-start gap-5">
                        <SpeakerChip name={line.speaker} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-3">
                            <span className="microlabel">{speakerLabel(line.speaker)}</span>
                            <span
                              className="text-[10px] tracking-[0.15em] text-[color:var(--color-muted-foreground)]"
                              style={{ fontFamily: "var(--font-mono)" }}
                            >
                              {fmtTime(line.timestamp)}
                            </span>
                          </div>
                          <p className="mt-2 text-[15px] leading-[1.6]">{line.text}</p>
                        </div>
                      </div>
                    </li>
                  ))}
                  <li className="border-t border-[color:var(--color-rule)]" />
                  {processing && <p className="microlabel mt-4">checking receipts…</p>}
                </ul>
              )}
            </section>

            <aside className="md:col-span-4 md:border-l md:border-[color:var(--color-rule)] md:pl-10 md:pt-10 pt-8">
              <div className="mb-6 flex items-baseline justify-between">
                <span className="microlabel">Contradictions</span>
                <span className="microlabel">{contradictions.length.toString().padStart(2, "0")} caught</span>
              </div>

              {contradictions.length === 0 ? (
                <div className="py-6">
                  <p className="text-[15px] leading-[1.6] text-[color:var(--color-muted-foreground)]">
                    None yet. When two statements collide, they land here — with a receipt.
                  </p>
                </div>
              ) : (
                <ul className="space-y-6">
                  {[...contradictions].reverse().map((c) => (
                    <li key={c.id}>
                      <AlertCard c={c} />
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </main>
        </>
      )}

      <footer className="relative mx-auto mt-16 max-w-[1400px] px-8 pb-10 md:px-14">
        <hr className="rule-line" />
        <div className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <span className="microlabel">receipts / edition 01</span>
          <span className="microlabel">supermemory local · groq reasoning · deepgram stt</span>
          <span className="microlabel">2026 —</span>
        </div>
      </footer>
    </div>
  );
}

/* ---------- Sub-components ---------- */

function RecordButton({ recording, onClick }: { recording: boolean; onClick: () => void }) {
  const [hover, setHover] = useState(false);
  const bg = recording ? "var(--color-alert)" : "var(--color-foreground)";
  const shadowColor = recording ? "var(--color-foreground)" : "var(--color-muted-foreground)";
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-pressed={recording}
      aria-label={recording ? "Stop listening" : "Start listening"}
      type="button"
      className="inline-flex items-center gap-3 rounded-full px-7 py-3.5 text-[13px] font-semibold uppercase tracking-[0.18em] text-white transition-transform duration-[150ms] ease-out"
      style={{
        backgroundColor: bg,
        transform: hover ? "scale(1.03)" : "scale(1)",
        boxShadow: hover ? `4px 4px 0 0 ${shadowColor}` : "0 0 0 0 transparent",
      }}
    >
      <span
        className="inline-block h-2.5 w-2.5 rounded-full"
        style={{ background: "white", opacity: recording ? 1 : 0.85 }}
      />
      {recording ? "Stop" : "Start recording"}
    </button>
  );
}

function IconButton({
  glyph,
  label,
  onClick,
  disabled,
  wide,
  active,
}: {
  glyph: string;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  wide?: boolean;
  active?: boolean;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      type="button"
      className={`inline-flex ${wide ? "h-9 px-3" : "h-9 w-9"} items-center justify-center rounded-[4px] text-white transition-transform duration-[150ms] ease-out hover:scale-[1.05] disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed`}
      style={{ backgroundColor: active ? "var(--color-alert)" : "var(--color-foreground)" }}
    >
      <span
        className={`${wide ? "text-[10px] tracking-[0.15em]" : "text-[14px]"} font-semibold uppercase leading-none`}
      >
        {glyph}
      </span>
    </button>
  );
}

function csvEscape(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function exportCSV(lines: TranscriptLine[], contradictions: Contradiction[]) {
  const rows: string[] = [];
  rows.push("Section,ID,Time,Speaker,Text,ContradictsWith,Reason");
  for (const l of lines) {
    rows.push(
      ["transcript", l.id, fmtTime(l.timestamp), speakerLabel(l.speaker), l.text, "", ""].map(csvEscape).join(","),
    );
  }
  for (const c of contradictions) {
    rows.push(
      ["contradiction", c.id, fmtTime(c.timestamp), speakerLabel(c.a.speaker), c.a.text, `line ${c.b.lineId}`, c.reason]
        .map(csvEscape)
        .join(","),
    );
    rows.push(
      ["contradiction", c.id, fmtTime(c.timestamp), speakerLabel(c.b.speaker), c.b.text, `line ${c.a.lineId}`, c.reason]
        .map(csvEscape)
        .join(","),
    );
  }
  downloadBlob(new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" }), `receipts-${stamp()}.csv`);
}

function exportPDF(lines: TranscriptLine[], contradictions: Contradiction[], duration: string) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 48;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const maxW = pageW - margin * 2;
  let y = margin;

  const ensure = (need: number) => {
    if (y + need > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(28);
  doc.text("receipts.", margin, y);
  y += 26;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(`Room session · ${duration} · ${new Date().toLocaleString()}`, margin, y);
  y += 20;
  doc.setDrawColor(180);
  doc.line(margin, y, pageW - margin, y);
  y += 20;

  doc.setTextColor(0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("TRANSCRIPT", margin, y);
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  for (const l of lines) {
    const header = `[${fmtTime(l.timestamp)}]  ${speakerLabel(l.speaker)}`;
    const wrapped = doc.splitTextToSize(l.text, maxW) as string[];
    ensure(14 + wrapped.length * 13 + 6);
    doc.setTextColor(140);
    doc.text(header, margin, y);
    y += 13;
    doc.setTextColor(0);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 13 + 6;
  }

  y += 10;
  ensure(40);
  doc.setDrawColor(180);
  doc.line(margin, y, pageW - margin, y);
  y += 20;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`CONTRADICTIONS (${contradictions.length})`, margin, y);
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);

  for (const c of contradictions) {
    const reason = doc.splitTextToSize(c.reason, maxW) as string[];
    const a = doc.splitTextToSize(`${speakerLabel(c.a.speaker)}: "${c.a.text}"`, maxW) as string[];
    const b = doc.splitTextToSize(`${speakerLabel(c.b.speaker)}: "${c.b.text}"`, maxW) as string[];
    const need = 14 + reason.length * 13 + a.length * 13 + 10 + b.length * 13 + 14;
    ensure(need);
    doc.setTextColor(232, 84, 62);
    doc.text(`! Contradiction · ${fmtTime(c.timestamp)}`, margin, y);
    y += 14;
    doc.setTextColor(0);
    doc.text(reason, margin, y);
    y += reason.length * 13 + 4;
    doc.text(a, margin, y);
    y += a.length * 13 + 4;
    doc.setTextColor(140);
    doc.text("vs.", margin, y);
    y += 12;
    doc.setTextColor(0);
    doc.text(b, margin, y);
    y += b.length * 13 + 14;
  }

  doc.save(`receipts-${stamp()}.pdf`);
}

function SpeakerChip({ name }: { name: string }) {
  return (
    <span
      className="mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[3px] text-[12px] font-semibold text-white"
      style={{ backgroundColor: colorForName(name), fontFamily: "var(--font-mono)" }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function AlertCard({ c }: { c: Contradiction }) {
  return (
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
        <span className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: "var(--color-alert)" }}>
          {speakerLabel(c.a.speaker)} contradicted themselves · {fmtTime(c.timestamp)}
        </span>
      </header>

      <p className="mb-4 text-[13px] font-medium leading-[1.5]">{c.reason}</p>

      <div className="space-y-3">
        <QuoteRow speaker={c.a.speaker} text={c.a.text} />
        <div className="microlabel pl-9">vs.</div>
        <QuoteRow speaker={c.b.speaker} text={c.b.text} />
      </div>
    </article>
  );
}

function QuoteRow({ speaker, text }: { speaker: string; text: string }) {
  return (
    <div className="flex items-start gap-3">
      <SpeakerChip name={speaker} />
      <p className="text-[13px] leading-[1.55] text-[color:var(--color-foreground)]">"{text}"</p>
    </div>
  );
}

function Spheres() {
  const spheres = [
    { size: 320, top: "-80px", right: "-60px", opacity: 0.55 },
    { size: 180, top: "42%", left: "-70px", opacity: 0.5 },
    { size: 240, bottom: "-100px", right: "22%", opacity: 0.45 },
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {spheres.map((s, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            width: s.size,
            height: s.size,
            top: s.top,
            left: s.left,
            right: s.right,
            bottom: s.bottom,
            opacity: s.opacity,
            borderRadius: "50%",
            background:
              "radial-gradient(circle at 32% 28%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.55) 32%, rgba(206,208,206,0.35) 65%, rgba(206,208,206,0.05) 100%)",
            boxShadow: "inset -20px -30px 60px rgba(37,50,55,0.08), 30px 40px 80px rgba(37,50,55,0.08)",
          }}
        />
      ))}
    </div>
  );
}

export default App;
