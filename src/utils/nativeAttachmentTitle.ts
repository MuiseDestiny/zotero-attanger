import { syncAttachmentTitle } from "./window";

type NativeItem = {
  renameAttachmentFile(
    name: string,
    options?: { unique?: boolean; updateTitle?: boolean; out?: object },
  ): Promise<unknown>;
  setAutoAttachmentTitle(options?: { forceFirstOfType?: boolean }): void;
};

// Zotero 10/11 renameFiles.mjs calls setAutoAttachmentTitle after a parent
// metadata rename, even on a no-op. Preserve filename titles in that same
// save, without suppressing the rename or reacting to manual title edits.
export function protectNativeAttachmentTitles(
  eligible: (item: Zotero.Item, filename: string) => boolean,
) {
  const target = Zotero.Item.prototype as unknown as NativeItem;
  // Leave older positional rename APIs and their function arity intact.
  if (
    typeof target.setAutoAttachmentTitle !== "function" ||
    target.renameAttachmentFile.length > 1
  )
    return;
  // Multiple parent notifications can start a rename before either saves.
  const pending = new WeakMap<
    Zotero.Item,
    { filename: string; count: number }
  >();
  const rename = new ztoolkit.Patch().setData({
    target,
    funcSign: "renameAttachmentFile",
    enabled: true,
    patcher: (original) =>
      function (this: Zotero.Item, ...args: Parameters<typeof original>) {
        const options = args[1];
        if (
          options?.unique &&
          options.updateTitle === false &&
          !options.out &&
          this.parentItemID &&
          this.attachmentContentType === "application/pdf"
        ) {
          const filename = this.attachmentFilename;
          if (
            filename &&
            this.getField("title") === filename &&
            eligible(this, filename)
          ) {
            // A rejected rename never reaches the native title assignment.
            return original.apply(this, args).then((result) => {
              if (this.getField("title") !== filename) return result;
              const previous = pending.get(this);
              if (previous?.filename === filename) {
                previous.count++;
              } else {
                pending.set(this, { filename, count: 1 });
              }
              return result;
            });
          }
        }
        return original.apply(this, args);
      },
  });
  const title = new ztoolkit.Patch().setData({
    target,
    funcSign: "setAutoAttachmentTitle",
    enabled: true,
    patcher: (original) =>
      function (this: Zotero.Item, ...args: Parameters<typeof original>) {
        const previous = pending.get(this);
        // Normalize Attachment Titles passes forceFirstOfType explicitly.
        if (
          previous &&
          !args.length &&
          this.getField("title") === previous.filename &&
          this.attachmentFilename
        ) {
          if (
            --previous.count === 0 ||
            previous.filename !== this.attachmentFilename
          ) {
            pending.delete(this);
          }
          syncAttachmentTitle(this, this.attachmentFilename);
          return;
        }
        pending.delete(this);
        return original.apply(this, args);
      },
  });
  return () => {
    title.unpatch();
    rename.unpatch();
  };
}
