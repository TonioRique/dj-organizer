import { useEffect, useReducer } from "react";
import { sampleDrives, sampleTracks } from "../data/sample-library";
import { applyExport, applyMoves, detectFor, reverseMoves, type ExportPlan, type Move } from "./library";
import type { Drive, Track } from "./types";

export const MUSIC_FOLDER = "C:\\Music\\DJ Library";
const STORAGE_KEY = "dj-organizer:v1";

export type State = {
  tracks: Track[];
  drives: Drive[];
  /** The last organize, kept so it can be undone. */
  lastMoves: Move[] | null;
};

export type Action =
  | { type: "detected"; ids: string[] }
  | { type: "organized"; moves: Move[] }
  | { type: "undo-organize" }
  | { type: "exported"; driveId: string; plan: ExportPlan }
  | { type: "reset" };

export function initialState(): State {
  return { tracks: sampleTracks(), drives: sampleDrives(), lastMoves: null };
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "detected": {
      const ids = new Set(action.ids);
      return {
        ...state,
        tracks: state.tracks.map((track) => (ids.has(track.id) ? { ...track, ...detectFor(track) } : track)),
      };
    }
    case "organized":
      return { ...state, tracks: applyMoves(state.tracks, action.moves), lastMoves: action.moves };
    case "undo-organize":
      if (!state.lastMoves) return state;
      return { ...state, tracks: applyMoves(state.tracks, reverseMoves(state.lastMoves)), lastMoves: null };
    case "exported":
      return {
        ...state,
        drives: state.drives.map((drive) => (drive.id === action.driveId ? applyExport(drive, action.plan) : drive)),
      };
    case "reset":
      return initialState();
  }
}

function load(): State {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return initialState();
    const parsed = JSON.parse(saved) as Partial<State>;
    if (!Array.isArray(parsed.tracks) || !Array.isArray(parsed.drives)) return initialState();
    return { tracks: parsed.tracks, drives: parsed.drives, lastMoves: parsed.lastMoves ?? null };
  } catch {
    return initialState();
  }
}

/** Library state for the demo, kept in this browser so a reload keeps your changes. */
export function useLibrary() {
  const [state, dispatch] = useReducer(reducer, undefined, load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Private mode or a full quota: the demo still works, it just forgets on reload.
    }
  }, [state]);

  return [state, dispatch] as const;
}
