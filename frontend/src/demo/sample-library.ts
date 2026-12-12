import type { CamelotKey } from "../lib/camelot";
import type { Role, Track } from "../lib/types";
import type { DemoDrive } from "./api";

type Row = [
  title: string,
  artist: string,
  bpm: number | null,
  key: CamelotKey | null,
  energy: number,
  genre: string,
  vibe: string,
  role: Role,
  folder: string,
  sizeKb: number,
];

// Fictional titles and artists, shaped like a small real library: most files still
// sit in one download folder, a few already have a genre folder, and three have no
// BPM or key in their tags yet.
const rows: Row[] = [
  ["Low Orbit", "Mara Venn", 124, "8A", 5, "House", "warm", "warm-up", "Unsorted", 9840],
  [
    "Glass Hallway",
    "Odd Index",
    122,
    "9A",
    4,
    "Deep House",
    "late night",
    "warm-up",
    "Unsorted",
    10212,
  ],
  ["Salt Flats", "Tessellate", 123, "8B", 5, "Deep House", "sunny", "warm-up", "Deep House", 11002],
  ["Concrete Choir", "Halden", 130, "5A", 8, "Techno", "dark", "peak", "Unsorted", 12540],
  ["Pressure Map", "Unit Nine", 132, "6A", 9, "Techno", "driving", "peak", "Techno", 11876],
  ["Cold Start", "Unit Nine", 131, "4A", 7, "Techno", "hypnotic", "build", "Unsorted", 13020],
  [
    "Night Bus Home",
    "Lio Saraiva",
    118,
    "10A",
    3,
    "Deep House",
    "melancholic",
    "closer",
    "Unsorted",
    9120,
  ],
  ["Neon Market", "Bruma", 126, "7B", 6, "Tech House", "groovy", "build", "Unsorted", 10456],
  ["Paper Lanterns", "Kaito Ren", 121, "11A", 4, "House", "dreamy", "warm-up", "House", 9988],
  ["Fault Line", "Halden", 133, "5A", 9, "Techno", "dark", "peak", "Unsorted", 12304],
  ["Tidal Index", "Odd Index", 125, "8A", 6, "Tech House", "groovy", "build", "Unsorted", 10870],
  ["Second Floor", "Mara Venn", 124, "9B", 6, "House", "uplifting", "build", "Unsorted", 10044],
  ["Rust & Chrome", "Ferro", 128, "3A", 7, "Melodic Techno", "epic", "build", "Unsorted", 14210],
  [
    "Afterglow Protocol",
    "Ferro",
    127,
    "2A",
    6,
    "Melodic Techno",
    "emotional",
    "closer",
    "Unsorted",
    13980,
  ],
  ["Dust Signal", "Bruma", 126, "7A", 7, "Tech House", "rolling", "peak", "Tech House", 10632],
  ["Late Checkout", "Lio Saraiva", 120, "10B", 3, "Deep House", "warm", "closer", "Unsorted", 9456],
  [
    "Ultraviolet Steps",
    "Tessellate",
    128,
    "12A",
    7,
    "Melodic Techno",
    "hypnotic",
    "build",
    "Unsorted",
    13544,
  ],
  ["Brass Tacks", "Duo Quarto", 92, "4B", 5, "Hip Hop", "boom bap", "warm-up", "Unsorted", 7320],
  [
    "Corner Store Sunday",
    "Duo Quarto",
    88,
    "5B",
    4,
    "Hip Hop",
    "laid back",
    "closer",
    "Unsorted",
    6980,
  ],
  ["Overpass", "Kemi Adé", 95, "6B", 6, "Hip Hop", "bouncy", "build", "Hip Hop", 7610],
  ["Signal Fire", "Kemi Adé", 98, "7A", 7, "Hip Hop", "energetic", "peak", "Unsorted", 7744],
  ["Marble Dance", "Kaito Ren", 123, "1A", 5, "House", "jazzy", "warm-up", "Unsorted", 10120],
  ["Iron Lung", "Ferro", 135, "4A", 10, "Techno", "industrial", "peak", "Unsorted", 12990],
  ["Overtime", "Bruma", 127, "6B", 8, "Tech House", "party", "peak", "Unsorted", 10508],
  ["Velvet Room", "Mara Venn", 122, "8A", 4, "Deep House", "intimate", "warm-up", "Unsorted", 9876],
  [
    "Halcyon Drift",
    "Tessellate",
    126,
    "9A",
    6,
    "Melodic Techno",
    "emotional",
    "build",
    "Unsorted",
    13322,
  ],
  ["Static Bloom", "Unit Nine", 130, null, 8, "Techno", "hypnotic", "peak", "Unsorted", 12112],
  ["Copper Wire", "Odd Index", 124, "3B", 5, "House", "funky", "build", "Unsorted", 10234],
  ["Three A.M. Logic", "Halden", null, null, 7, "Techno", "dark", "build", "Unsorted", 12876],
  ["Soft Landing", "Lio Saraiva", 117, "11B", 2, "Deep House", "calm", "closer", "Unsorted", 8890],
  ["Orchard Lights", "Kaito Ren", null, "2B", 5, "House", "sunny", "warm-up", "Unsorted", 10002],
  ["Hard Reset", "Unit Nine", 134, "6A", 9, "Techno", "relentless", "peak", "Unsorted", 12650],
];

function fileName(title: string): string {
  return `${title.replace(/[^\p{L}\p{N}]+/gu, " ").trim()}.mp3`;
}

export function sampleTracks(): Track[] {
  return rows.map(
    ([title, artist, bpm, key, energy, genre, vibe, role, folder, sizeKb], index) => ({
      id: `t${String(index + 1).padStart(2, "0")}`,
      bpmDetected: null,
      keyDetected: null,
      energyEstimated: false,
      genreManual: false,
      inPlace: folder === genre,
      title,
      artist,
      bpm,
      key,
      energy,
      genre,
      vibe,
      role,
      path: `${folder}/${artist} - ${fileName(title)}`,
      sizeBytes: sizeKb * 1024,
      duration: null,
      analysisError: null,
    }),
  );
}

export function sampleDrives(): DemoDrive[] {
  return [
    {
      serial: "usb-e",
      label: "DJ USB",
      root: "E:\\",
      fileSystem: "FAT32",
      free: 13.9 * 1024 ** 3,
      dest: "E:\\DJ Library",
      // An older copy: two tracks already there, one of them since re-encoded.
      files: {
        "Techno/Unit Nine - Pressure Map.mp3": 11876 * 1024,
        "Deep House/Tessellate - Salt Flats.mp3": 10400 * 1024,
      },
    },
    {
      serial: "usb-f",
      label: "BACKUP",
      root: "F:\\",
      fileSystem: "exFAT",
      free: 220 * 1024 ** 2,
      dest: "F:\\DJ Library",
      files: {},
    },
  ];
}
