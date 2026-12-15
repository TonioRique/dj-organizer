/// <reference lib="webworker" />
import { analyze } from "./dsp";

export type Request = {
  id: number;
  samples: Float32Array;
  genre: string | null;
  knownBpm: number | null;
};
export type Reply = { id: number; result: ReturnType<typeof analyze> };

// The analysis takes seconds per track: away from the page, it never freezes the interface.
self.onmessage = (event: MessageEvent<Request>) => {
  const { id, samples, genre, knownBpm } = event.data;
  let result: ReturnType<typeof analyze>;
  try {
    result = analyze(samples, genre, knownBpm);
  } catch (error) {
    result = { error: error instanceof Error ? error.message : String(error), code: "decode" };
  }
  self.postMessage({ id, result } satisfies Reply);
};
