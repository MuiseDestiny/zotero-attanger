import { normalizeAttachmentPath } from "./attachmentFiles";

export type RecentDownload = {
  path: string;
  folder: string;
  size: number;
  modified: number;
};

/** Scan only direct, visible files. On ties, keep the configured folder order. */
export function getRecentDownloads(folders: string[], newestOnly: boolean) {
  const downloads: RecentDownload[] = [];
  const seen = new Set<string>();
  for (const folder of folders) {
    try {
      const entries = Zotero.File.pathToFile(folder).directoryEntries;
      try {
        while (entries.hasMoreElements()) {
          const file = entries
            .getNext()
            .QueryInterface(Components.interfaces.nsIFile) as nsIFile;
          try {
            if (file.isHidden() || !file.isFile()) continue;
            const modified = Number(file.lastModifiedTime);
            if (!Number.isFinite(modified)) continue;
            if (newestOnly && downloads[0]?.modified >= modified) continue;
            const size = Number(file.fileSize);
            if (!Number.isFinite(size) || size < 0) continue;
            const download = { path: file.path, folder, size, modified };
            if (newestOnly) {
              downloads[0] = download;
            } else {
              const key = normalizeAttachmentPath(download.path);
              if (seen.has(key)) continue;
              seen.add(key);
              downloads.push(download);
            }
          } catch (error) {
            ztoolkit.log("Cannot read download entry", folder, error);
          }
        }
      } finally {
        entries.close?.();
      }
    } catch (error) {
      ztoolkit.log("Cannot list download folder", folder, error);
    }
  }
  return newestOnly
    ? downloads
    : downloads.sort((a, b) => b.modified - a.modified);
}
