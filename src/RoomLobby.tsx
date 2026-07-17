import { useState } from "react";
import { generateRoomCode, normalizeRoomCode } from "./lib/room";

interface Props {
  onEnter: (roomCode: string, username: string) => void;
}

export default function RoomLobby({ onEnter }: Props) {
  const [mode, setMode] = useState<"choose" | "create" | "join">("choose");
  const [username, setUsername] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [createdCode] = useState(() => generateRoomCode());

  return (
    <div className="relative mx-auto flex min-h-[70vh] max-w-[1400px] flex-col items-center justify-center px-8 md:px-14">
      <span className="microlabel">A live conversation ledger — 2026</span>
      <h1
        className="mt-4 text-center text-[56px] leading-[0.9] tracking-[-0.045em] md:text-[80px]"
        style={{ fontFamily: "var(--font-display)", fontWeight: 900 }}
      >
        receipts<span style={{ color: "var(--color-alert)" }}>.</span>
      </h1>

      {mode === "choose" && (
        <div className="mt-10 flex flex-col gap-4 sm:flex-row">
          <button
            type="button"
            onClick={() => setMode("create")}
            className="rounded-full px-7 py-3.5 text-[13px] font-semibold uppercase tracking-[0.18em] text-white"
            style={{ backgroundColor: "var(--color-foreground)" }}
          >
            Create a room
          </button>
          <button
            type="button"
            onClick={() => setMode("join")}
            className="rounded-full border px-7 py-3.5 text-[13px] font-semibold uppercase tracking-[0.18em]"
            style={{ borderColor: "var(--color-foreground)", color: "var(--color-foreground)" }}
          >
            Join a room
          </button>
        </div>
      )}

      {mode === "create" && (
        <div className="mt-10 flex w-full max-w-sm flex-col gap-4">
          <div className="text-center">
            <span className="microlabel">Room code — share this with others</span>
            <p
              className="mt-2 text-[40px] tracking-[0.1em]"
              style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}
            >
              {createdCode}
            </p>
          </div>
          <input
            autoFocus
            type="text"
            placeholder="Your name"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="rounded-[4px] border px-4 py-3 text-[15px] outline-none"
            style={{ borderColor: "var(--color-rule)", background: "white" }}
          />
          <button
            type="button"
            disabled={!username.trim()}
            onClick={() => onEnter(createdCode, username.trim())}
            className="rounded-full px-7 py-3.5 text-[13px] font-semibold uppercase tracking-[0.18em] text-white disabled:opacity-40"
            style={{ backgroundColor: "var(--color-foreground)" }}
          >
            Enter room
          </button>
          <button type="button" className="microlabel" onClick={() => setMode("choose")}>
            ← Back
          </button>
        </div>
      )}

      {mode === "join" && (
        <div className="mt-10 flex w-full max-w-sm flex-col gap-4">
          <input
            autoFocus
            type="text"
            placeholder="Room code"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
            className="rounded-[4px] border px-4 py-3 text-center text-[24px] tracking-[0.2em] outline-none"
            style={{ borderColor: "var(--color-rule)", background: "white", fontFamily: "var(--font-mono)" }}
          />
          <input
            type="text"
            placeholder="Your name"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="rounded-[4px] border px-4 py-3 text-[15px] outline-none"
            style={{ borderColor: "var(--color-rule)", background: "white" }}
          />
          <button
            type="button"
            disabled={!username.trim() || normalizeRoomCode(roomCode).length === 0}
            onClick={() => onEnter(normalizeRoomCode(roomCode), username.trim())}
            className="rounded-full px-7 py-3.5 text-[13px] font-semibold uppercase tracking-[0.18em] text-white disabled:opacity-40"
            style={{ backgroundColor: "var(--color-foreground)" }}
          >
            Join room
          </button>
          <button type="button" className="microlabel" onClick={() => setMode("choose")}>
            ← Back
          </button>
        </div>
      )}
    </div>
  );
}
