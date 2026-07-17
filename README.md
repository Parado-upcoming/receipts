# receipts.

Say it once. We'll remember.

**Receipts** is a live conversation ledger: everyone joins a room from their
own device, talks into their own mic, and the app catches it — in real time —
when someone contradicts something they said earlier in the same
conversation. Every claim, every contradiction, timestamped and cited.

Built for the [Supermemory Local hackathon](https://supermemory.ai) —
Supermemory Local is the persistent memory layer behind every claim, every
contradiction, and every past session you can browse back through.

## How it works

- **Rooms, not diarization guesswork.** Create a room, get a short code,
  share it. Everyone joins from their own device with their own mic — no
  limit on how many people, no algorithm trying to guess who's talking.
  Speaker identity is just... whatever name you typed in.
- **Live transcription** via Deepgram (`nova-3`).
- **Claim extraction + contradiction detection** via Groq (`llama-3.1-8b-instant`
  for fast extraction, `llama-3.3-70b-versatile` for the actual contradiction
  reasoning).
- **Supermemory Local** stores every line, claim, and contradiction —
  encrypted, on your own machine, forever browsable via the built-in
  Sessions view.
- **Multi-device**, same-WiFi only. The host's machine runs everything;
  other devices just need the host's LAN address and the room code.

## Running it

Everything is local — nothing leaves your network.

```bash
cd receipts
cp .env.example .env   # fill in your own API keys (see below)
npm install
./start.sh
```

`start.sh` starts Supermemory Local (if it isn't already running) and the
app's dev server over HTTPS (required for microphone access to work on
devices other than the host's own machine — see below).

Open the **Local** address on your own computer, or the **Network** address
on any other device on the same WiFi.

### API keys you'll need

All free-tier friendly:

- `VITE_GROQ_API_KEY` / `GROQ_API_KEY` — [console.groq.com](https://console.groq.com)
- `VITE_DEEPGRAM_API_KEY` — [deepgram.com](https://deepgram.com) ($200 free credit on signup)
- `VITE_SUPERMEMORY_API_KEY` — auto-generated the first time Supermemory Local boots; printed in its startup log

### Joining from another device

Other devices need to go through a one-time browser warning first — the dev
server uses a self-signed HTTPS certificate (required for mic access outside
`localhost`). Tap **"Show Details" → "visit this website"** when prompted.

## Tech stack

React + TypeScript + Vite + Tailwind v4, no backend of our own beyond
Supermemory Local itself.
