import type { CamelotKey } from "./camelot";

export type Role = "warm-up" | "build" | "peak" | "closer";

export const ROLES: Role[] = ["warm-up", "build", "peak", "closer"];

export type Track = {
  id: string;
  title: string;
  artist: string;
  /** Null until it is read from the tags or detected from the audio. */
  bpm: number | null;
  key: CamelotKey | null;
  /** 1 (ambient) to 10 (peak time). */
  energy: number;
  genre: string;
  vibe: string;
  role: Role;
  /** Path inside the music folder, with forward slashes: "Unsorted/track.mp3". */
  path: string;
  sizeKb: number;
};

export type Drive = {
  id: string;
  label: string;
  letter: string;
  fileSystem: "FAT32" | "exFAT" | "NTFS";
  freeKb: number;
  /** Files already on the drive, by path inside the export folder, with their size. */
  files: Record<string, number>;
};
