import type { Language, Move } from "../lib/camelot";
import type { JobKind, Role } from "../lib/types";

type Count = (count: number) => string;

function numbers(locale: string) {
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return {
    number: (value: number) => plain.format(value),
    size: (bytes: number) => {
      if (bytes >= 1024 ** 3) return `${one.format(bytes / 1024 ** 3)} GB`;
      if (bytes >= 1024 ** 2) return `${one.format(bytes / 1024 ** 2)} MB`;
      return `${Math.round(bytes / 1024)} KB`;
    },
  };
}

const enCount =
  (one: string, many: string): Count =>
  (count) =>
    `${count} ${count === 1 ? one : many}`;

const en = {
  ...numbers("en-US"),
  tracks: enCount("track", "tracks"),
  files: enCount("file", "files"),

  language: { label: "Language", en: "English", pt: "Português" },
  sound: { off: "Turn on preview sound", on: "Sound on" },
  volume: "Volume",
  demo: {
    footer:
      "Demo with fictional tracks and covers. The previews are loops made in each track's key and tempo; in the app they play the track itself. Changes stay in this browser.",
    restore: "Restore the demo library",
  },

  deck: {
    label: "Deck",
    empty: "Nothing on the deck yet. Pick a track in the library.",
    play: "Play",
    pause: "Pause",
    cue: "Back to start",
    of: (time: string, length: string) => `${time} of ${length}`,
    summary: (bpm: string, energy: string) => `${bpm} BPM, energy ${energy} of 10.`,
    ofTotal: (total: string) => `of ${total}`,
    hint: "Drag the record to scratch. The arrow keys nudge it, space plays or pauses.",
    jog: (title: string, time: string, length: string) =>
      `Jog wheel, ${title}, ${time} of ${length}`,
    noCover: "This track has no cover in its tags",
    cover: (title: string) => `Cover of ${title}, read from the tags`,
    cannotPlay: "This file cannot be played here. The browser does not read its format.",
    noSound: "This browser cannot play audio.",
    unknown: "unknown",
    named: (n: number) => `Deck ${n}`,
    playDeck: (n: number) => `Play deck ${n}`,
    pauseDeck: (n: number) => `Pause deck ${n}`,
    jogOf: (n: number, title: string, time: string, length: string) =>
      `Jog wheel of deck ${n}, ${title}, ${time} of ${length}`,
    equalizer: "Equalizer",
    bands: ["Low", "Mid", "High"] as [string, string, string],
    filter: "Filter",
    bandOf: (band: string, n: number) => `${band} of deck ${n}`,
    filterOf: (n: number) =>
      `Filter of deck ${n}: turn left to cut the highs, right to cut the lows, the middle leaves it alone`,
    volume: "Volume",
    volumeOf: (n: number) => `Volume of deck ${n}`,
  },

  mixer: {
    crossfader: "Crossfader",
    crossfaderLabel: "Crossfader between deck 1 and deck 2",
    note: "Drag to go from deck 1 to deck 2. A double click centres it.",
  },

  suggest: {
    title: "Mixes with this one",
    lead: "Tracks in neighbouring keys mix without a clash. Hover to listen, click to load one on the deck.",
    none: "No track in the library is in a key next to this one.",
    noKey: "This track has no key yet. Analyze the audio to find what mixes with it.",
    move: {
      same: "Same key",
      up: "One step forward: lifts the energy",
      down: "One step back: calms it a little",
      brighter: "Same key in major: brightens the mood",
      darker: "Same key in minor: darkens the mood",
    } satisfies Record<Move, string>,
    load: (title: string) => `Load ${title} on the deck. Hover to listen.`,
    idle: "No preview playing",
    muted: "Turn on the sound to listen",
    toDeck2: "Hover to listen. Click to load it on deck 2.",
    stripTitle: (title: string) => `Mixes with ${title}, on deck 1`,
    stripLead:
      "Hover to listen. Click to load it on deck 2; with deck 2 open, a click changes its track.",
    onDeck2: "On deck 2",
    why: {
      same: "same key",
      up: "neighbour +1",
      down: "neighbour −1",
      brighter: "relative key",
      darker: "relative key",
    } satisfies Record<Move, string>,
    energy: (energy: number) => `Energy ${energy}`,
    loadTo2: (title: string, key: string, bpm: string) =>
      `${title}, ${key}, ${bpm} BPM. Hover to listen, click to load it on deck 2`,
    alreadyOn2: (title: string) => `${title}, already on deck 2`,
    previewing: (title: string, meta: string) =>
      `Preview: ${title}, ${meta}. Deck 1 is lower while it plays.`,
    hoverHint: "Hover over a track to hear its preview.",
  },

  library: {
    title: "Library",
    hint: "Select a track to load it on the deck",
    folder: "Music folder",
    folderPlaceholder: "D:\\Music",
    scan: "Scan",
    browse: "Browse…",
    browseTitle: "Choose the music folder",
    hidePending: "Hide this notice",
    actions: "Library actions",
    pending: (count: number, names: string) =>
      `${count === 1 ? "1 track has" : `${count} tracks have`} not been analyzed yet: ${names}.`,
    more: (count: number) => `and ${count} more`,
    pendingHint:
      "The analysis listens to the audio to find the BPM, key and energy the tags do not have. Tracks already analyzed are left alone.",
    showPending: "Show them",
    analyzePending: (count: number) => `Analyze ${en.tracks(count)}`,
    organize: "Organize by genre",
    export: "Export to USB",
    undo: "Undo organize",
    loose: "Organize loose files",
    looseHint: (count: number) =>
      `Moves the ${en.files(count)} lying in the music folder itself into their genre folders, right away. Undo organize puts them back.`,
    undoHint: (count: number) => `Puts ${en.files(count)} back where they were`,
    stop: "Stop",
    problems: enCount("problem", "problems"),
    progress: (label: string, done: number, total: number) => `${label}, ${done} of ${total}`,
    job: {
      scan: "Reading tags",
      analyze: "Listening to the audio",
      organize: "Moving files",
      undo: "Putting files back",
      export: "Copying files",
    } satisfies Record<JobKind, string>,
    empty:
      "Your tracks appear here after the first scan. Scanning only reads files, it changes nothing.",
    emptyFolder: "There are no audio files in this folder.",
    noMatch: "No track matches these filters.",
  },

  filters: {
    label: "Filter the library",
    search: "Search",
    searchPlaceholder: "Title, artist or vibe",
    genre: "Genre",
    allGenres: "All genres",
    bpm: "BPM",
    bpmFrom: "Lowest BPM",
    bpmTo: "Highest BPM",
    from: "from",
    to: "to",
    energy: "Energy",
    anyEnergy: "Any",
    energyAtLeast: (energy: number) => `${energy} and up`,
    mixes: (key: string) => `Only what mixes with the deck (${key})`,
    notAnalyzed: "Only tracks not analyzed yet",
    shown: (shown: number, total: number) => `${shown} of ${en.tracks(total)}`,
    clear: "Clear filters",
  },

  table: {
    label: "Tracks",
    track: "Track",
    key: "Key",
    bpm: "BPM",
    energy: "Energy",
    genre: "Genre",
    load: (title: string) => `Load ${title} on the deck`,
    edit: (title: string) => `Edit ${title}`,
    editColumn: "Edit",
    loaded: "on the deck",
    mixes: "mixes with the deck",
    needsAnalysis: "needs analysis",
    analysisFailed: "could not be analyzed",
    energyValue: (energy: number, estimated: boolean) =>
      `Energy ${energy} of 10${estimated ? ", estimated from the audio" : ""}`,
    disagrees: (detected: string) => `The audio sounds like ${detected}`,
    notInFolder: "Not in its genre folder yet",
  },

  editor: {
    genre: "Genre",
    energy: "Energy",
    estimated: (energy: number) => `Estimated (${energy})`,
    useEstimate: "Use the estimate",
    role: "Role",
    noRole: "None",
    vibe: "Vibe",
    vibePlaceholder: "dark, groovy",
    fileGenre: "Use the genre from the file",
    close: "Close",
  },

  roles: {
    "warm-up": "warm-up",
    build: "build",
    peak: "peak",
    closer: "closer",
  } satisfies Record<Role, string>,
  /** The backend's folder for tracks with no genre keeps its English name on disk. */
  unknownGenre: "Unknown genre",

  dialog: { cancel: "Cancel", close: "Close" },

  organize: {
    title: "Organize by genre",
    move: (count: number) => `Move ${en.files(count)}`,
    working: "Working out the moves…",
    nothing: "Every track is already in its genre folder.",
    lead: "Each track goes into a folder named after its genre. Nothing is overwritten or deleted, and you can undo this from the library.",
    rekordbox:
      "Rekordbox and other DJ software remember where each file was. After the move, tracks you already imported show as missing there until you relocate them.",
    from: (folder: string) => `from ${folder}`,
  },

  export: {
    title: "Export to USB",
    copy: (count: number) => `Copy ${en.files(count)}`,
    drive: "Drive",
    unnamed: "Unnamed drive",
    free: (fileSystem: string, free: string) => `${fileSystem}, ${free} free`,
    noDrive: "No USB drive found. Connect one and check again.",
    checkAgain: "Check again",
    comparing: "Comparing your library with the drive…",
    new: "New on the drive",
    changed: "Changed since the last copy",
    same: "Already there",
    noSpace: (needed: string, free: string) =>
      `This copy needs ${needed} and the drive has ${free} free. Pick another drive or free some space on it.`,
    nothing: "This drive already has every track. Nothing to copy.",
    toCopy: (size: string) => `${size} to copy into`,
    keeps: "Nothing on the drive is deleted.",
    extra: (count: number) =>
      `${en.tracks(count)} on the drive ${count === 1 ? "is" : "are"} not in the library, or ${count === 1 ? "is" : "are"} in another folder there. Files you organized after the last export appear twice until you delete the old copies.`,
    tooBig: (files: string) => `Skipped, because FAT32 does not take files over 4 GB: ${files}`,
    rekordbox:
      "This copies the music files. Rekordbox playlists, beat grids and hot cues are not included; for those, export the drive from Rekordbox.",
  },

  notice: {
    loading: "Loading the library…",
    firstScan: "Type the path of your music folder and scan it.",
    inLibrary: (count: number) => `${en.tracks(count)} in the library.`,
    scanStopped: "Scan stopped. The library is as it was.",
    stopped: (done: number, total: number) =>
      `Stopped after ${done} of ${total}. What was finished is kept.`,
    scanned: (total: number, added: number, removed: number) => {
      const changes = [added && `${added} new`, removed && `${removed} gone`].filter(Boolean);
      return `Found ${en.tracks(total)}${changes.length ? `: ${changes.join(", ")}` : ""}.`;
    },
    analyzed: (count: number) => `Analyzed ${en.tracks(count)}.`,
    moved: (count: number) => `Moved ${en.files(count)} into genre folders.`,
    movedTo: (moves: string) => `Moved: ${moves}.`,
    restored: (count: number) => `Put ${en.files(count)} back.`,
    copied: (count: number, size: string, dest: string) =>
      `Copied ${en.files(count)} (${size}) to ${dest}. Eject the drive before unplugging it.`,
  },

  /** Problems the backend reports, by code. Unknown codes show the backend's English text. */
  problem: {
    offline: () => "Cannot reach DJ Organizer. Is it still running in the terminal?",
    failed: (p: { status?: unknown }) => `The request failed (${String(p.status)}).`,
    busy: () => "Another task is still running.",
    picker_open: () => "The folder picker is already open. Look for it behind this window.",
    picker_failed: () => "The folder picker could not open. Type the folder instead.",
    scan_first: () => "Scan a music folder first.",
    folder_required: () => "Type the path of your music folder.",
    folder_not_found: (p: { folder?: unknown }) => `Folder not found: ${String(p.folder)}`,
    folder_unavailable: (p: { folder?: unknown }) =>
      `The music folder is not available: ${String(p.folder)}`,
    drive_unavailable: (p: { path?: unknown }) =>
      `${String(p.path)} is not available. Is the drive still connected?`,
    drive_gone: () => "That drive is no longer connected.",
    drive_disconnected: (p: { copied?: unknown }) =>
      `The drive was disconnected after ${String(p.copied)} files. Those are complete; connect it and export again to copy the rest.`,
    copy_inside: () => "The copy cannot be inside the music folder, nor the other way around.",
    no_space: () => "There is not enough free space on the drive.",
    plan_changed: () => "The library changed since this preview. Check the new one first.",
    nothing_to_undo: () => "There is nothing to undo.",
    track_missing: () => "That track is no longer in the library.",
    energy_range: () => "Energy goes from 1 to 10.",
    role_invalid: () => "That role does not exist.",
    unexpected: (p: { detail?: unknown }) => `Unexpected problem: ${String(p.detail)}`,
  } as Record<string, (params: Record<string, unknown>) => string>,

  /** Why one file failed. "os" and "decode" keep the text of the system or the decoder. */
  fileProblem: {
    too_short: "shorter than 5 seconds",
    needs_ffmpeg: "this format needs ffmpeg, which is not installed",
    crashed: "the analysis crashed on this file",
    too_big_fat32: "larger than 4 GB, the limit of FAT32",
    gone: "no longer where it was moved to",
  } as Record<string, string>,
};

export type Messages = typeof en;

const ptCount =
  (one: string, many: string): Count =>
  (count) =>
    `${count} ${count === 1 ? one : many}`;

const pt: Messages = {
  ...numbers("pt-BR"),
  tracks: ptCount("faixa", "faixas"),
  files: ptCount("arquivo", "arquivos"),

  language: { label: "Idioma", en: "English", pt: "Português" },
  sound: { off: "Ligar som das prévias", on: "Som ligado" },
  volume: "Volume",
  demo: {
    footer:
      "Demonstração com faixas e capas fictícias. As prévias são loops feitos no tom e no BPM de cada faixa; no app, elas tocam a própria faixa. As mudanças ficam neste navegador.",
    restore: "Restaurar a biblioteca de demonstração",
  },

  deck: {
    label: "Deck",
    empty: "Nada no deck ainda. Escolha uma faixa na biblioteca.",
    play: "Tocar",
    pause: "Pausar",
    cue: "Voltar ao início",
    of: (time, length) => `${time} de ${length}`,
    summary: (bpm, energy) => `${bpm} BPM, energia ${energy} de 10.`,
    ofTotal: (total) => `de ${total}`,
    hint: "Arraste o disco para fazer scratch. As setas avançam aos poucos e o espaço toca ou pausa.",
    jog: (title, time, length) => `Jog wheel, ${title}, ${time} de ${length}`,
    noCover: "Esta faixa não tem capa nos metadados",
    cover: (title) => `Capa de ${title}, lida dos metadados`,
    cannotPlay: "Este arquivo não toca aqui. O navegador não lê esse formato.",
    noSound: "Este navegador não consegue tocar áudio.",
    unknown: "desconhecido",
    named: (n) => `Deck ${n}`,
    playDeck: (n) => `Tocar o deck ${n}`,
    pauseDeck: (n) => `Pausar o deck ${n}`,
    jogOf: (n, title, time, length) => `Jog do deck ${n}, ${title}, ${time} de ${length}`,
    equalizer: "Equalização",
    bands: ["Graves", "Médios", "Agudos"],
    filter: "Filtro",
    bandOf: (band, n) => `${band} do deck ${n}`,
    filterOf: (n) =>
      `Filtro do deck ${n}: para a esquerda corta os agudos, para a direita corta os graves, no meio não mexe`,
    volume: "Volume",
    volumeOf: (n) => `Volume do deck ${n}`,
  },

  mixer: {
    crossfader: "Crossfader",
    crossfaderLabel: "Crossfader entre o deck 1 e o deck 2",
    note: "Arraste para passar do deck 1 para o deck 2. Clique duas vezes para centralizar.",
  },

  suggest: {
    title: "Combina com esta",
    lead: "Faixas em tons vizinhos mixam sem choque. Passe o mouse para ouvir, clique para levar ao deck.",
    none: "Nenhuma faixa da biblioteca está num tom vizinho a este.",
    noKey: "Esta faixa ainda não tem tom. Analise o áudio para ver o que combina com ela.",
    move: {
      same: "Mesmo tom",
      up: "Um passo à frente: sobe a energia",
      down: "Um passo atrás: acalma um pouco",
      brighter: "Mesmo tom em maior: clareia o clima",
      darker: "Mesmo tom em menor: escurece o clima",
    },
    load: (title) => `Carregar ${title} no deck. Passe o mouse para ouvir.`,
    idle: "Nenhuma prévia tocando",
    muted: "Ligue o som para ouvir",
    toDeck2: "Passe o mouse para ouvir. Clique para levar ao deck 2.",
    stripTitle: (title) => `Combina com ${title}, do deck 1`,
    stripLead:
      "Passe o mouse para ouvir. Clique para levar ao deck 2; com o deck 2 aberto, o clique troca a faixa dele.",
    onDeck2: "No deck 2",
    why: {
      same: "mesmo tom",
      up: "vizinho +1",
      down: "vizinho −1",
      brighter: "tom relativo",
      darker: "tom relativo",
    },
    energy: (energy) => `Energia ${energy}`,
    loadTo2: (title, key, bpm) =>
      `${title}, ${key}, ${bpm} BPM. Passe o mouse para ouvir, clique para levar ao deck 2`,
    alreadyOn2: (title) => `${title}, já no deck 2`,
    previewing: (title, meta) => `Prévia: ${title}, ${meta}. O deck 1 abaixa enquanto ela toca.`,
    hoverHint: "Passe o mouse numa faixa para ouvir a prévia.",
  },

  library: {
    title: "Biblioteca",
    hint: "Selecione uma faixa para carregar no deck",
    folder: "Pasta de músicas",
    folderPlaceholder: "D:\\Músicas",
    scan: "Ler pasta",
    browse: "Procurar…",
    browseTitle: "Escolha a pasta de músicas",
    hidePending: "Fechar este aviso",
    actions: "Ações da biblioteca",
    pending: (count, names) =>
      `${count === 1 ? "1 faixa ainda não foi analisada" : `${count} faixas ainda não foram analisadas`}: ${names}.`,
    more: (count) => `e mais ${count}`,
    pendingHint:
      "A análise ouve o áudio para achar o BPM, o tom e a energia que as tags não têm. Faixas já analisadas ficam de fora.",
    showPending: "Mostrar quais são",
    analyzePending: (count) => `Analisar ${pt.tracks(count)}`,
    organize: "Organizar por gênero",
    export: "Exportar para USB",
    undo: "Desfazer organização",
    loose: "Organizar soltas",
    looseHint: (count) =>
      `Move na hora ${count === 1 ? "o arquivo solto" : `os ${count} arquivos soltos`} na pasta de músicas para a pasta do gênero. Desfazer organização devolve.`,
    undoHint: (count) => `Devolve ${pt.files(count)} para onde estavam`,
    stop: "Parar",
    problems: ptCount("problema", "problemas"),
    progress: (label, done, total) => `${label}, ${done} de ${total}`,
    job: {
      scan: "Lendo as tags",
      analyze: "Ouvindo o áudio",
      organize: "Movendo arquivos",
      undo: "Devolvendo os arquivos",
      export: "Copiando arquivos",
    },
    empty:
      "Suas faixas aparecem aqui depois da primeira leitura. Ler a pasta só lê os arquivos, não muda nada.",
    emptyFolder: "Não há arquivos de áudio nesta pasta.",
    noMatch: "Nenhuma faixa passa por estes filtros.",
  },

  filters: {
    label: "Filtrar a biblioteca",
    search: "Buscar",
    searchPlaceholder: "Título, artista ou clima",
    genre: "Gênero",
    allGenres: "Todos os gêneros",
    bpm: "BPM",
    bpmFrom: "BPM mínimo",
    bpmTo: "BPM máximo",
    from: "de",
    to: "até",
    energy: "Energia",
    anyEnergy: "Qualquer",
    energyAtLeast: (energy) => `${energy} ou mais`,
    mixes: (key) => `Só o que combina com o deck (${key})`,
    notAnalyzed: "Só as que faltam analisar",
    shown: (shown, total) => `${shown} de ${pt.tracks(total)}`,
    clear: "Limpar filtros",
  },

  table: {
    label: "Faixas",
    track: "Faixa",
    key: "Tom",
    bpm: "BPM",
    energy: "Energia",
    genre: "Gênero",
    load: (title) => `Carregar ${title} no deck`,
    edit: (title) => `Editar ${title}`,
    editColumn: "Editar",
    loaded: "no deck",
    mixes: "combina com o deck",
    needsAnalysis: "falta analisar",
    analysisFailed: "não deu para analisar",
    energyValue: (energy, estimated) =>
      `Energia ${energy} de 10${estimated ? ", estimada pelo áudio" : ""}`,
    disagrees: (detected) => `O áudio parece ${detected}`,
    notInFolder: "Ainda fora da pasta do gênero",
  },

  editor: {
    genre: "Gênero",
    energy: "Energia",
    estimated: (energy) => `Estimada (${energy})`,
    useEstimate: "Usar a estimativa",
    role: "Papel no set",
    noRole: "Nenhum",
    vibe: "Clima",
    vibePlaceholder: "sombrio, dançante",
    fileGenre: "Usar o gênero do arquivo",
    close: "Fechar",
  },

  roles: {
    "warm-up": "aquecimento",
    build: "subida",
    peak: "pico",
    closer: "encerramento",
  },
  unknownGenre: "Gênero desconhecido",

  dialog: { cancel: "Cancelar", close: "Fechar" },

  organize: {
    title: "Organizar por gênero",
    move: (count) => `Mover ${pt.files(count)}`,
    working: "Calculando o que vai mudar de lugar…",
    nothing: "Todas as faixas já estão na pasta do seu gênero.",
    lead: "Cada faixa vai para uma pasta com o nome do seu gênero. Nada é sobrescrito nem apagado, e dá para desfazer pela biblioteca.",
    rekordbox:
      "O Rekordbox e outros programas de DJ guardam onde cada arquivo estava. Depois de mover, as faixas que você já importou aparecem como ausentes lá até você usar o Relocate.",
    from: (folder) => `de ${folder}`,
  },

  export: {
    title: "Exportar para USB",
    copy: (count) => `Copiar ${pt.files(count)}`,
    drive: "Unidade",
    unnamed: "Unidade sem nome",
    free: (fileSystem, free) => `${fileSystem}, ${free} livres`,
    noDrive: "Nenhum pen drive encontrado. Conecte um e verifique de novo.",
    checkAgain: "Verificar de novo",
    comparing: "Comparando a biblioteca com o pen drive…",
    new: "Novas no pen drive",
    changed: "Mudaram desde a última cópia",
    same: "Já estão lá",
    noSpace: (needed, free) =>
      `Esta cópia precisa de ${needed} e o pen drive tem ${free} livres. Escolha outra unidade ou libere espaço nela.`,
    nothing: "Este pen drive já tem todas as faixas. Nada a copiar.",
    toCopy: (size) => `${size} para copiar em`,
    keeps: "Nada é apagado do pen drive.",
    extra: (count) =>
      `${pt.tracks(count)} no pen drive não ${count === 1 ? "está" : "estão"} na biblioteca, ou ${count === 1 ? "está" : "estão"} em outra pasta lá. Arquivos que você organizou depois da última exportação aparecem duas vezes até você apagar as cópias antigas.`,
    tooBig: (files) =>
      `Ficaram de fora, porque o FAT32 não aceita arquivos acima de 4 GB: ${files}`,
    rekordbox:
      "Isto copia os arquivos de música. Playlists, beat grids e hot cues do Rekordbox não vão junto; para isso, exporte o pen drive pelo Rekordbox.",
  },

  notice: {
    loading: "Carregando a biblioteca…",
    firstScan: "Digite o caminho da sua pasta de músicas e leia a pasta.",
    inLibrary: (count) => `${pt.tracks(count)} na biblioteca.`,
    scanStopped: "Leitura interrompida. A biblioteca ficou como estava.",
    stopped: (done, total) =>
      `Parado depois de ${done} de ${total}. O que já tinha terminado foi mantido.`,
    scanned: (total, added, removed) => {
      const changes = [added && `${added} novas`, removed && `${removed} sumiram`].filter(Boolean);
      return `${pt.tracks(total)} encontradas${changes.length ? `: ${changes.join(", ")}` : ""}.`;
    },
    analyzed: (count) => `${pt.tracks(count)} analisadas.`,
    moved: (count) => `${pt.files(count)} movidos para as pastas de gênero.`,
    movedTo: (moves) => `Movidos: ${moves}.`,
    restored: (count) => `${pt.files(count)} devolvidos.`,
    copied: (count, size, dest) =>
      `${pt.files(count)} copiados (${size}) para ${dest}. Ejete o pen drive antes de tirá-lo.`,
  },

  problem: {
    offline: () => "Não foi possível falar com o DJ Organizer. Ele ainda está rodando no terminal?",
    failed: (p) => `O pedido falhou (${String(p.status)}).`,
    busy: () => "Outra tarefa ainda está rodando.",
    picker_open: () => "O seletor de pastas já está aberto. Procure atrás desta janela.",
    picker_failed: () => "Não deu para abrir o seletor de pastas. Digite a pasta.",
    scan_first: () => "Leia uma pasta de músicas primeiro.",
    folder_required: () => "Digite o caminho da sua pasta de músicas.",
    folder_not_found: (p) => `Pasta não encontrada: ${String(p.folder)}`,
    folder_unavailable: (p) => `A pasta de músicas não está disponível: ${String(p.folder)}`,
    drive_unavailable: (p) =>
      `${String(p.path)} não está disponível. O pen drive ainda está conectado?`,
    drive_gone: () => "Esse pen drive não está mais conectado.",
    drive_disconnected: (p) =>
      `O pen drive foi desconectado depois de ${String(p.copied)} arquivos. Esses estão completos; conecte de novo e exporte para copiar o resto.`,
    copy_inside: () => "A cópia não pode ficar dentro da pasta de músicas, nem o contrário.",
    no_space: () => "Não há espaço livre suficiente no pen drive.",
    plan_changed: () => "A biblioteca mudou desde esta prévia. Confira a nova antes.",
    nothing_to_undo: () => "Não há nada para desfazer.",
    track_missing: () => "Essa faixa não está mais na biblioteca.",
    energy_range: () => "A energia vai de 1 a 10.",
    role_invalid: () => "Esse papel não existe.",
    unexpected: (p) => `Problema inesperado: ${String(p.detail)}`,
  },

  fileProblem: {
    too_short: "tem menos de 5 segundos",
    needs_ffmpeg: "este formato precisa do ffmpeg, que não está instalado",
    crashed: "a análise travou neste arquivo",
    too_big_fat32: "maior que 4 GB, o limite do FAT32",
    gone: "não está mais onde foi colocado",
  },
};

export const MESSAGES: Record<Language, Messages> = { en, pt };
