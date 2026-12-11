"""Finds USB drives (Windows only; elsewhere, export to a path from the command line)."""

import os
import shutil


def list_drives(exclude: str | None = None) -> list[dict]:
    """Drives to export to. Skips the system drive and the one that holds `exclude`.

    Many external disks report themselves as fixed, so those are listed too, after removable ones.
    """
    if os.name != "nt":
        return []
    import ctypes

    kernel = ctypes.windll.kernel32
    skip = {os.environ.get("SystemDrive", "C:").upper()}
    if exclude:
        skip.add(os.path.splitdrive(exclude)[0].upper())
    letters, found = kernel.GetLogicalDrives(), []
    for index in range(26):
        root = f"{chr(65 + index)}:\\"
        if not letters & (1 << index) or root[:2] in skip:
            continue
        kind = kernel.GetDriveTypeW(root)
        if kind not in (2, 3):  # 2: removable, 3: fixed
            continue
        info = _volume(root)
        if info is None:  # an empty card reader, for instance
            continue
        try:
            usage = shutil.disk_usage(root)
        except OSError:
            continue
        found.append(
            {**info, "root": root, "free": usage.free, "total": usage.total, "removable": kind == 2}
        )
    return sorted(found, key=lambda drive: not drive["removable"])


def _volume(root: str) -> dict | None:
    import ctypes

    label, system = ctypes.create_unicode_buffer(261), ctypes.create_unicode_buffer(261)
    serial = ctypes.c_uint32()
    ok = ctypes.windll.kernel32.GetVolumeInformationW(
        root, label, 261, ctypes.byref(serial), None, None, system, 261
    )
    if not ok:
        return None
    return {"serial": f"{serial.value:08X}", "label": label.value, "fileSystem": system.value}


def file_system(path: str) -> str:
    if os.name != "nt":
        return ""
    info = _volume(os.path.splitdrive(os.path.abspath(path))[0] + "\\")
    return info["fileSystem"] if info else ""
