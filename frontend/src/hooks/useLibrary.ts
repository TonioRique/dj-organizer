import { useCallback, useEffect, useRef, useState } from "react";
import { formatSize, plural } from "../lib/library";
import type { Api, Job, Library, TrackChanges } from "../lib/types";

const POLL_MS = 400;
const EMPTY: Library = { root: "", tracks: [], genres: [], undoable: 0 };

export type Notice = { text: string; error?: boolean; details?: string[] };

/** One sentence about how a task ended. */
export function describe(job: Job): Notice {
  if (job.status === "failed") return { text: job.error, error: true };
  if (job.status === "cancelled") {
    if (job.kind === "scan") return { text: "Scan stopped. The library is as it was." };
    return { text: `Stopped after ${job.done} of ${job.total}. What was finished is kept.` };
  }
  if (job.status !== "done") return { text: "" };
  switch (job.kind) {
    case "scan": {
      const { total, added, removed } = job.result;
      const changes = [added && `${added} new`, removed && `${removed} gone`].filter(Boolean);
      return {
        text: `Found ${plural(total, "track")}${changes.length ? `: ${changes.join(", ")}` : ""}.`,
      };
    }
    case "analyze":
      return {
        text: `Analyzed ${plural(job.result.analyzed, "track")}.`,
        details: job.result.errors,
      };
    case "organize":
      return {
        text: `Moved ${plural(job.result.moved, "file")} into genre folders.`,
        details: job.result.errors,
      };
    case "undo":
      return {
        text: `Put ${plural(job.result.restored, "file")} back.`,
        details: job.result.errors,
      };
    case "export":
      return {
        text: `Copied ${plural(job.result.copied, "file")} (${formatSize(job.result.bytes)}) to ${job.result.dest}. Eject the drive before unplugging it.`,
        details: job.result.errors,
      };
  }
}

/** The library, the running task and the last message, kept in step with the backend. */
export function useLibrary(api: Api) {
  const [library, setLibrary] = useState<Library>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [notice, setNotice] = useState<Notice>({ text: "Loading the library…" });
  const alive = useRef(true);

  const fail = useCallback((error: unknown) => {
    setNotice({ text: error instanceof Error ? error.message : String(error), error: true });
  }, []);

  /** Polls a task until it ends, then reloads the library and reports. */
  const follow = useCallback(
    async (started: Job) => {
      let current = started;
      while (alive.current && current.status === "running") {
        setJob(current);
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        current = await api.job();
      }
      if (!alive.current) return;
      setLibrary(await api.library());
      setNotice(describe(current));
    },
    [api],
  );

  const run = useCallback(
    async (start: () => Promise<Job>) => {
      try {
        await follow(await start());
      } catch (error) {
        fail(error);
      } finally {
        setJob(null);
      }
    },
    [follow, fail],
  );

  useEffect(() => {
    alive.current = true;
    async function load() {
      try {
        const [data, running] = await Promise.all([api.library(), api.job()]);
        if (!alive.current) return;
        setLibrary(data);
        setLoaded(true);
        setNotice({
          text: data.root
            ? `${plural(data.tracks.length, "track")} in the library.`
            : "Type the path of your music folder and scan it.",
        });
        // The page was reloaded in the middle of a task: pick it up again.
        if (running.status === "running") await run(async () => running);
      } catch (error) {
        fail(error);
      }
    }
    void load();
    return () => {
      alive.current = false;
    };
  }, [api, run, fail]);

  const updateTrack = useCallback(
    async (id: string, changes: TrackChanges) => {
      try {
        setLibrary(await api.updateTrack(id, changes));
      } catch (error) {
        fail(error);
      }
    },
    [api, fail],
  );

  const cancel = useCallback(() => void api.cancel().catch(fail), [api, fail]);

  return { library, loaded, job, notice, run, cancel, updateTrack };
}
