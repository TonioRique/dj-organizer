import type { Api } from "../lib/types";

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
    throw new Error("Cannot reach DJ Organizer. Is it still running in the terminal?");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (data as { error?: unknown } | null)?.error;
    throw new Error(
      typeof message === "string" ? message : `The request failed (${response.status}).`,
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
  analyze: () => request("/api/analyze", {}),
  updateTrack: (id, changes) => request("/api/track", { id, changes }),
  organizePlan: () => request("/api/organize"),
  organize: (planId) => request("/api/organize", { planId }),
  undoOrganize: () => request("/api/organize/undo", {}),
  drives: () => request("/api/drives"),
  exportPlan: (drive) => request("/api/export/plan", { drive }),
  export: (drive) => request("/api/export", { drive }),
};
