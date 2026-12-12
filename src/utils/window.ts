export { isWindowAlive };

/**
 * Check if the window is alive.
 * Useful to prevent opening duplicate windows.
 * @param win
 */
function isWindowAlive(win?: Window) {
  return win && !Components.utils.isDeadWrapper(win) && !win.closed;
}

function* focusedAttachmentHeaders(attachment: Zotero.Item) {
  for (const win of Zotero.getMainWindows()) {
    const header = win.document.activeElement?.closest("item-pane-header") as
      | (Element & {
          item?: Zotero.Item;
          titleField?: { focused: boolean; value: string };
          blurOpenField?: () => Promise<void>;
        })
      | null
      | undefined;
    if (header?.item?.id === attachment.id) {
      yield header;
    }
  }
}

/** Finish a focused Zotero title edit before writing the attachment title. */
export async function finishAttachmentTitleEdit(attachment: Zotero.Item) {
  for (const header of focusedAttachmentHeaders(attachment)) {
    await header.blurOpenField?.();
  }
}

export function syncAttachmentTitle(attachment: Zotero.Item, title: string) {
  const previousTitle = attachment.getField("title");
  attachment.setField("title", title);

  // Zotero only updates the Escape value of a focused title field. On blur
  // it saves the displayed value, so refresh it unless the user is typing.
  for (const { titleField } of focusedAttachmentHeaders(attachment)) {
    if (titleField?.focused && titleField.value === previousTitle) {
      titleField.value = title;
    }
  }
}
