import { SR, type Analysis } from "./dsp";
import type { Reply, Request } from "./worker";

/** The file as mono samples at the analysis rate, decoded by the browser itself. */
export async function decodeMono(file: Blob): Promise<Float32Array> {
  const data = await file.arrayBuffer();
  // Decoding needs a context; an offline one at the analysis rate also resamples and mixes down.
  const probe = new OfflineAudioContext(1, 1, SR);
  const decoded = await probe.decodeAudioData(data);
  const length = Math.ceil(decoded.duration * SR);
  if (length <= 0) return new Float32Array(0);
  const context = new OfflineAudioContext(1, length, SR);
  const source = context.createBufferSource();
  source.buffer = decoded;
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

/** A few workers, each analyzing one track at a time. */
export function analysisPool(size: number) {
  const workers = Array.from(
    { length: size },
    () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );
  const idle = [...workers];
  const waiting: (() => void)[] = [];
  let next = 0;

  async function run(samples: Float32Array, genre: string | null, knownBpm: number | null) {
    while (idle.length === 0) await new Promise<void>((resolve) => waiting.push(resolve));
    const worker = idle.pop()!;
    const id = next++;
    try {
      return await new Promise<Analysis>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<Reply>) => {
          if (event.data.id === id) resolve(event.data.result);
        };
        worker.onerror = (event) => reject(new Error(event.message || "analysis worker"));
        worker.postMessage({ id, samples, genre, knownBpm } satisfies Request, [samples.buffer]);
      });
    } finally {
      idle.push(worker);
      waiting.shift()?.();
    }
  }

  return { run, close: () => workers.forEach((worker) => worker.terminate()) };
}
