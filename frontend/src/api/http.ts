import type { Api, Problem } from "../lib/types";

/** A failed request, with the problem the backend reported so it can be shown in any language. */
export class ApiError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.message);
    this.name = "ApiError";
    this.problem = problem;
  }
}

/** Whatever was thrown, as a problem that can be put into words. */
export function toProblem(error: unknown): Problem {
  if (error instanceof ApiError) return error.problem;
  const message = error instanceof Error ? error.message : String(error);
  return { code: "", message, params: {} };
}

function isProblem(value: unknown): value is Problem {
  const data = value as Partial<Problem> | null;
  return typeof data?.code === "string" && typeof data.message === "string";
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(
      path,
      body === undefined
        ? undefined
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
    );
  } catch {
    throw new ApiError({
      code: "offline",
      message: "Cannot reach DJ Organizer. Is it still running in the terminal?",
      params: {},
    });
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      isProblem(data)
        ? { code: data.code, message: data.message, params: data.params ?? {} }
        : {
            code: "failed",
            message: `The request failed (${response.status}).`,
            params: { status: response.status },
          },
    );
  }
  return data as T;
}

/** The Python backend, on the same address as the interface. */
export const httpApi: Api = {
  library: () => request("/api/library"),
  job: () => request("/api/job"),
  cancel: () => request("/api/job/cancel", {}),
  scan: (folder) => request("/api/scan", { folder }),
  browse: async (initial, title) =>
    (await request<{ folder: string | null }>("/api/browse", { initial, title })).folder,
  analyze: () => request("/api/analyze", {}),
  updateTrack: (id, changes) => request("/api/track", { id, changes }),
  organizePlan: () => request("/api/organize"),
  organize: (planId) => request("/api/organize", { planId }),
  undoOrganize: () => request("/api/organize/undo", {}),
  organizeLoose: () => request("/api/organize/loose", {}),
  drives: () => request("/api/drives"),
  exportPlan: (drive) => request("/api/export/plan", { drive }),
  export: (drive) => request("/api/export", { drive }),
  audioUrl: (track) => `/api/audio/${encodeURIComponent(track.id)}`,
  // The size changes when the file is rewritten, so a new picture gets a new address.
  coverUrl: (track) => `/api/cover/${encodeURIComponent(track.id)}?v=${track.sizeBytes}`,
};
