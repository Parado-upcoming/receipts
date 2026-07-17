export interface MicCapture {
  stop: () => void;
  sampleRate: number;
}

function floatTo16BitPCM(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return output;
}

// Continuously streams raw 16-bit PCM audio frames — no client-side voice
// activity detection or chunking. Deepgram's streaming API does its own
// endpointing (pause/utterance detection) server-side, which is far more
// reliable than guessing chunk boundaries ourselves, especially around quick
// interruptions/back-and-forth between speakers.
export function startMicCapture(onFrame: (pcm: Int16Array) => void): Promise<MicCapture> {
  return new Promise((resolve, reject) => {
    navigator.mediaDevices
      .getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      .then((stream) => {
        const audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);

        processor.onaudioprocess = (event) => {
          const input = event.inputBuffer.getChannelData(0);
          onFrame(floatTo16BitPCM(input));
        };

        source.connect(processor);
        processor.connect(audioCtx.destination);

        resolve({
          sampleRate: audioCtx.sampleRate,
          stop: () => {
            processor.disconnect();
            source.disconnect();
            stream.getTracks().forEach((t) => t.stop());
            audioCtx.close();
          },
        });
      })
      .catch(reject);
  });
}
