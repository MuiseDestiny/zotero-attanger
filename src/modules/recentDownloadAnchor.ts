type DownloadTarget = { itemID: number } | { collectionID: number };

type ZoteroTree = {
  id?: string;
  getRowIndexByID?(id: number | string): number | false;
  tree?: { getRowElement?(index: number): Element | null };
};

/** Resolve the original target by ID each time. Zotero recycles its tree rows. */
export function getDownloadAnchor(
  doc: Document,
  pane: typeof ZoteroPane,
  target: DownloadTarget,
): { x: number; top: number; bottom: number } | undefined {
  const item = "itemID" in target;
  const view = (item ? pane.itemsView : pane.collectionsView) as
    | ZoteroTree
    | false
    | undefined;
  if (!view) return;
  const index = view.getRowIndexByID?.(
    item ? target.itemID : `C${target.collectionID}`,
  );
  if (typeof index !== "number" || index < 0) return;
  const row =
    view.tree?.getRowElement?.(index) ??
    (view.id ? doc.getElementById(`${view.id}-row-${index}`) : null);
  if (!row?.isConnected) return;
  const rect = row.getBoundingClientRect();
  const body = row.closest(".virtualized-table-body")?.getBoundingClientRect();
  const width = doc.defaultView?.innerWidth ?? 0;
  const height = doc.defaultView?.innerHeight ?? 0;
  const left = Math.max(0, rect.left, body?.left ?? 0);
  const right = Math.min(width, rect.right, body?.right ?? width);
  const top = Math.max(0, rect.top, body?.top ?? 0);
  const bottom = Math.min(height, rect.bottom, body?.bottom ?? height);
  if (right <= left || bottom <= top) return;
  return { x: (left + right) / 2, top, bottom };
}
