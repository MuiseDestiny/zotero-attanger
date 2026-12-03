import { getPref } from "../utils/prefs";
import { getWorkMode, type WorkMode } from "../utils/workMode";
import {
  isWithinAttachmentDirectory,
  isZoteroStoragePath,
} from "./attachmentFiles";

export type RelativeAttachmentDestination = {
  basePath: string;
  subdirectory: string;
  path: string;
};

export function usesRelativeDestination(mode = getWorkMode()) {
  return mode === "linked" && getPref("destRelativeToZotero") === true;
}

export function getLinkedAttachmentBaseDirectory() {
  const base = Zotero.Prefs.get("baseAttachmentPath");
  if (
    typeof base !== "string" ||
    !base ||
    Zotero.Prefs.get("saveRelativeAttachmentPath") !== true
  ) {
    return;
  }
  try {
    if (Zotero.File.pathToFile(base).isDirectory()) return base;
  } catch {
    // The configured root may be unmounted or inaccessible.
  }
}

function relativeDirectoryPath(base: string, subdirectory: string) {
  // Use forward slashes in preferences so the same folder works on any OS.
  const parts = subdirectory.split("/");
  if (
    parts.some((part) => !part || /[\\<>:"|?*\u0000-\u001f]|[. ]$/.test(part))
  ) {
    return;
  }
  try {
    const path = PathUtils.joinRelative(
      base,
      parts.join(Zotero.isWin ? "\\" : "/"),
    );
    if (isWithinAttachmentDirectory(path, base) && !isZoteroStoragePath(path)) {
      return path;
    }
  } catch {
    // Invalid platform path.
  }
}

export function getRelativeAttachmentDestination():
  | RelativeAttachmentDestination
  | undefined {
  const basePath = getLinkedAttachmentBaseDirectory();
  const subdirectory = getPref("relativeDestDir");
  if (!basePath || typeof subdirectory !== "string") return;
  const path = relativeDirectoryPath(basePath, subdirectory);
  if (path) return { basePath, subdirectory, path };
}

export function isCurrentRelativeDestination(
  destination: RelativeAttachmentDestination,
) {
  return (
    usesRelativeDestination() &&
    getPref("relativeDestDir") === destination.subdirectory &&
    Zotero.Prefs.get("saveRelativeAttachmentPath") === true &&
    Zotero.Prefs.get("baseAttachmentPath") === destination.basePath
  );
}

export function getConfiguredDestinationPath(mode: WorkMode = getWorkMode()) {
  if (usesRelativeDestination(mode)) {
    return getRelativeAttachmentDestination()?.path;
  }
  const path = getPref("destDir");
  if (typeof path === "string" && path.trim()) return path;
}

export function getSelectedRelativeDirectory(
  base: string,
  selectedPath: string,
) {
  const portablePath = (path: string) =>
    (Zotero.isWin ? path.replace(/\\/g, "/") : path).replace(/\/+$/, "");
  const root = portablePath(base);
  const selected = portablePath(selectedPath);
  const prefix = root + "/";
  const hasPrefix = Zotero.isWin
    ? selected.toLowerCase().startsWith(prefix.toLowerCase())
    : selected.startsWith(prefix);
  if (!hasPrefix) return;
  const subdirectory = selected.slice(prefix.length);
  if (relativeDirectoryPath(base, subdirectory)) return subdirectory;
}
