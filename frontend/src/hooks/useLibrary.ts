import { useCallback, useEffect, useRef, useState } from "react";
import { toProblem } from "../api/http";
import type { Messages } from "../i18n/messages";
import { problemText } from "../i18n/text";
import type { Api, FileProblem, Job, Library, TrackChanges } from "../lib/types";

const POLL_MS = 400;
const EMPTY: Library = { root: "", tracks: [], genres: [], undoable: 0 };

/** The last message, worded when it is shown so that it follows the language on screen. */
export type Notice = { text: (t: Messages) => string; error?: boolean; details?: FileProblem[] };

const say = (text: (t: Messages) => string, details?: FileProblem[]): Notice => ({
  text,
  details,
});

/** One sentence about how a task ended. */
export function describe(job: Job): Notice {
  if (job.status === "failed") return { text: (t) => problemText(t, job.error), error: true };
  if (job.status === "cancelled") {
    if (job.kind === "scan") return say((t) => t.notice.scanStopped);
    return say((t) => t.notice.stopped(job.done, job.total));
  }
  if (job.status !== "done") return say(() => "");
  switch (job.kind) {
    case "scan": {
      const { total, added, removed } = job.result;
      return say((t) => t.notice.scanned(total, added, removed));
    }
    case "analyze":
      return say((t) => t.notice.analyzed(job.result.analyzed), job.result.errors);
    case "organize": {
      const { moved, moves, errors } = job.result;
      // A few moves are worth naming one by one: the person sees what went where.
      if (moves && moves.length > 0 && moves.length <= 5) {
        const list = moves.map((m) => `${m.file} → ${m.folder}`).join(", ");
        return say((t) => t.notice.movedTo(list), errors);
      }
      return say((t) => t.notice.moved(moved), errors);
    }
    case "undo":
      return say((t) => t.notice.restored(job.result.restored), job.result.errors);
    case "export": {
      const { copied, bytes, dest, errors } = job.result;
      return say((t) => t.notice.copied(copied, t.size(bytes), dest), errors);
    }
  }
}

/** The library, the running task and the last message, kept in step with the backend. */
export function useLibrary(api: Api) {
  const [library, setLibrary] = useState<Library>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [notice, setNotice] = useState<Notice>(say((t) => t.notice.loading));
  const alive = useRef(true);

  const fail = useCallback((error: unknown) => {
    const problem = toProblem(error);
    setNotice({ text: (t) => problemText(t, problem), error: true });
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
        const count = data.tracks.length;
        setNotice(say((t) => (data.root ? t.notice.inLibrary(count) : t.notice.firstScan)));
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

  return { library, loaded, job, notice, run, cancel, updateTrack, fail };
}
