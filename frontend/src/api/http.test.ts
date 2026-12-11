import { afterEach, expect, it, vi } from "vitest";
import { ApiError, httpApi } from "./http";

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

it("passes on the backend's problem, with its code and values", async () => {
  answer(
    400,
    '{"error":"Folder not found: X","code":"folder_not_found","message":"Folder not found: X","params":{"folder":"X"}}',
  );
  const error = await httpApi.scan("X").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).problem).toEqual({
    code: "folder_not_found",
    message: "Folder not found: X",
    params: { folder: "X" },
  });
});

it("explains answers that are not JSON and a backend that is gone", async () => {
  answer(502, "<html>");
  await expect(httpApi.library()).rejects.toThrow("The request failed (502).");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(httpApi.library()).rejects.toThrow("Cannot reach DJ Organizer");
});
