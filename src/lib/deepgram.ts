export interface TranscribedLine {
  text: string;
  timestamp: number;
}

export interface DeepgramStream {
  sendAudio: (pcm: Int16Array) => void;
  close: () => void;
}

// No diarization here — in the room model, each device belongs to exactly
// one known participant (their entered username), so there's no speaker
// ambiguity to resolve. Far simpler and more accurate than guessing.
export function startDeepgramStream(
  sampleRate: number,
  onLine: (line: TranscribedLine) => void,
  onError: (err: Error) => void,
): DeepgramStream {
  const apiKey = import.meta.env.VITE_DEEPGRAM_API_KEY;
  const url =
    `wss://api.deepgram.com/v1/listen?model=nova-3&smart_format=true` +
    `&punctuate=true&interim_results=false&encoding=linear16&sample_rate=${sampleRate}&channels=1`;

  const socket = new WebSocket(url, ["token", apiKey]);
  let open = false;
  const queue: Int16Array[] = [];

  socket.onopen = () => {
    open = true;
    for (const pcm of queue) socket.send(pcm.buffer as ArrayBuffer);
    queue.length = 0;
  };

  socket.onmessage = (event) => {
    let msg: any;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg.type !== "Results" || !msg.speech_final) return;

    const transcript: string = msg.channel?.alternatives?.[0]?.transcript ?? "";
    if (!transcript.trim()) return;
    onLine({ text: transcript.trim(), timestamp: Date.now() });
  };

  socket.onerror = () => {
    onError(new Error("Deepgram stream connection error"));
  };

  socket.onclose = (event) => {
    if (!event.wasClean && open) {
      onError(new Error(`Deepgram stream closed unexpectedly (code ${event.code})`));
    }
  };

  return {
    sendAudio: (pcm) => {
      if (open) socket.send(pcm.buffer as ArrayBuffer);
      else queue.push(pcm);
    },
    close: () => {
      if (open) {
        try {
          socket.send(JSON.stringify({ type: "CloseStream" }));
        } catch {
          // ignore
        }
      }
      socket.close();
    },
  };
}
