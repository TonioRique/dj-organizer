/**
 * File operations on the folder the person picked, that never overwrite anything. Paths are
 * relative to that folder, with forward slashes.
 */

export type Dir = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>;
};
type Movable = FileSystemFileHandle & {
  move?: (destination: FileSystemDirectoryHandle, name: string) => Promise<void>;
};

const partsOf = (path: string) => path.split("/").filter(Boolean);
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export async function dirAt(root: Dir, path: string, create = false): Promise<Dir> {
  let dir: FileSystemDirectoryHandle = root;
  for (const part of partsOf(path)) dir = await dir.getDirectoryHandle(part, { create });
  return dir as Dir;
}

export async function fileHandleAt(root: Dir, path: string): Promise<FileSystemFileHandle> {
  return (await dirAt(root, parentOf(path))).getFileHandle(baseOf(path));
}

export async function exists(root: Dir, path: string): Promise<boolean> {
  try {
    await fileHandleAt(root, path);
    return true;
  } catch {
    return false;
  }
}

/** The folders right inside `root`. */
export async function foldersIn(root: Dir): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of root.values()) if (entry.kind === "directory") names.push(entry.name);
  return names.sort();
}

/** Moves a file within the picked folder, creating the folders it needs; refuses to overwrite. */
export async function moveFile(root: Dir, from: string, to: string): Promise<void> {
  if (await exists(root, to)) {
    throw new DOMException("a file with this name is already there", "InvalidModificationError");
  }
  const handle = (await fileHandleAt(root, from)) as Movable;
  const target = await dirAt(root, parentOf(to), true);
  if (handle.move) {
    await handle.move(target, baseOf(to));
    return;
  }
  // Browsers without move(): a full copy first, and the original goes only once it is there.
  const copy = await target.getFileHandle(baseOf(to), { create: true });
  try {
    const writable = await copy.createWritable();
    await writable.write(await handle.getFile());
    await writable.close();
  } catch (error) {
    await target.removeEntry(baseOf(to)).catch(() => undefined);
    throw error;
  }
  await (await dirAt(root, parentOf(from))).removeEntry(baseOf(from));
}

async function isEmpty(dir: Dir): Promise<boolean> {
  for await (const entry of dir.values()) {
    void entry;
    return false;
  }
  return true;
}

/** Deletes the folder at `path` if it is empty, then its parents; the picked folder stays. */
export async function removeEmptyFolders(root: Dir, path: string): Promise<void> {
  let current = path;
  while (current) {
    try {
      if (!(await isEmpty(await dirAt(root, current)))) return;
      await (await dirAt(root, parentOf(current))).removeEntry(baseOf(current));
    } catch {
      return;
    }
    current = parentOf(current);
  }
}
