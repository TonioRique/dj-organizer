import { afterEach, expect, it, vi } from "vitest";
import { httpApi } from "./http";

const answer = (status: number, body: string) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status })),
  );

afterEach(() => vi.unstubAllGlobals());

it("sends changes as JSON, which the backend requires", async () => {
  answer(200, "{}");
  await httpApi.updateTrack("7", { energy: null });
  expect(fetch).toHaveBeenCalledWith("/api/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"id":"7","changes":{"energy":null}}',
  });
});

it("passes on the backend's explanation", async () => {
  answer(400, '{"error":"Folder not found: X"}');
  await expect(httpApi.scan("X")).rejects.toThrow("Folder not found: X");
});

it("explains answers that are not JSON and a backend that is gone", async () => {
  answer(502, "<html>");
  await expect(httpApi.library()).rejects.toThrow("The request failed (502).");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(httpApi.library()).rejects.toThrow("Cannot reach DJ Organizer");
});
