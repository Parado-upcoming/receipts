// Excludes visually ambiguous characters (0/O, 1/I/L) so codes are easy to
// read aloud or type on a phone.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

const SPEAKER_PALETTE = ["#253237", "#5C6B73", "#7A93A0", "#9DB4C0", "#B0785C", "#6B7A3D"];

// Consistent color per username, without needing a shared registry —
// any two devices hash the same name to the same color independently.
export function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  return SPEAKER_PALETTE[Math.abs(hash) % SPEAKER_PALETTE.length];
}

export interface RoomMembership {
  roomCode: string;
  username: string;
}

const STORAGE_KEY = "receipts:room";

export function saveRoomMembership(membership: RoomMembership): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(membership));
}

export function loadRoomMembership(): RoomMembership | null {
  const raw = sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.roomCode === "string" && typeof parsed.username === "string") return parsed;
  } catch {
    // ignore
  }
  return null;
}

export function clearRoomMembership(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}
