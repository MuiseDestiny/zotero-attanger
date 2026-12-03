export { isWindowAlive };

/**
 * Check if the window is alive.
 * Useful to prevent opening duplicate windows.
 * @param win
 */
function isWindowAlive(win?: Window) {
  return win && !Components.utils.isDeadWrapper(win) && !win.closed;
}

/** Finish a focused Zotero title edit before writing the attachment title. */
export async function finishAttachmentTitleEdit(attachment: Zotero.Item) {
  for (const win of Zotero.getMainWindows()) {
    const header = win.document.activeElement?.closest("item-pane-header") as
      | (Element & {
          item?: Zotero.Item;
          blurOpenField?: () => Promise<void>;
        })
      | null
      | undefined;
    if (header?.item?.id === attachment.id) {
      await header.blurOpenField?.();
    }
  }
}
