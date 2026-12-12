import { UNKNOWN_GENRE } from "../lib/genres";
import type { FileProblem, Problem } from "../lib/types";
import type { Messages } from "./messages";

/** A problem from the backend, in the language on screen when its code is known here. */
export function problemText(t: Messages, problem: Problem): string {
  return t.problem[problem.code]?.(problem.params) ?? problem.message;
}

export function fileProblemText(t: Messages, problem: FileProblem): string {
  return `${problem.file}: ${t.fileProblem[problem.code] ?? problem.message}`;
}

/** The genre as shown; the backend's folder for tracks with no genre has an English name. */
export function genreLabel(t: Messages, genre: string): string {
  return genre === UNKNOWN_GENRE ? t.unknownGenre : genre;
}
