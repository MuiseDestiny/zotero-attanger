/* eslint-disable no-undef */
pref("extensions.zotero.__addonRef__.enable", true);
// Empty until startup migrates the legacy attachType/destDir preferences:
// "stored", "linked" or "copy".
pref("extensions.zotero.__addonRef__.workMode", "");
pref("extensions.zotero.__addonRef__.attachType", "linking");
pref("extensions.zotero.__addonRef__.subfolderFormat", `{{collection}}`);
pref("extensions.zotero.__addonRef__.slashAsSubfolderDelimiter", true);
pref("extensions.zotero.__addonRef__.sourceDir", "");
// Additional download folders as a JSON string array; sourceDir stays primary.
pref("extensions.zotero.__addonRef__.extraSourceDirs", "[]");
pref("extensions.zotero.__addonRef__.confirmAttachNewFile", false);
pref("extensions.zotero.__addonRef__.readPDFtitle", "nonCJK");
pref("extensions.zotero.__addonRef__.destDir", "");
pref("extensions.zotero.__addonRef__.destRelativeToZotero", false);
pref("extensions.zotero.__addonRef__.relativeDestDir", "");
pref("extensions.zotero.__addonRef__.autoMove", true);
pref("extensions.zotero.__addonRef__.autoRecognizeImportedPDF", true);
pref("extensions.zotero.__addonRef__.autoRenameOnModify", false);
pref("extensions.zotero.__addonRef__.autoRenameOnModifyDebounceEnabled", true);
pref("extensions.zotero.__addonRef__.autoRenameOnModifyDebounceMs", 1000);
pref("extensions.zotero.__addonRef__.autoRenameOnModifyDelayEnabled", false);
pref("extensions.zotero.__addonRef__.autoRenameOnModifyDelayMs", 0);

pref("extensions.zotero.__addonRef__.attachNewFile.shortcut", "Ctrl + I");
pref("extensions.zotero.__addonRef__.matchAttachment.shortcut", "Ctrl + M");
pref("extensions.zotero.__addonRef__.renameAttachment.shortcut", "Ctrl + R");
pref(
  "extensions.zotero.__addonRef__.renameMoveAttachment.shortcut",
  "Ctrl + Shift + R",
);
pref(
  "extensions.zotero.__addonRef__.moveAttachment.shortcut",
  "Ctrl + Shift + M",
);

pref("extensions.zotero.__addonRef__.attachNewFile.shortcut.enable", true);
pref("extensions.zotero.__addonRef__.matchAttachment.shortcut.enable", true);
pref("extensions.zotero.__addonRef__.renameAttachment.shortcut.enable", false);
pref(
  "extensions.zotero.__addonRef__.renameMoveAttachment.shortcut.enable",
  false,
);
pref("extensions.zotero.__addonRef__.moveAttachment.shortcut.enable", false);

pref(
  "extensions.zotero.__addonRef__.fileTypes",
  "pdf,doc,docx,txt,rtf,djvu,epub",
);
pref(
  "extensions.zotero.__addonRef__.filenameAsPrefixRules",
  "",
);
pref(
  "extensions.zotero.__addonRef__.filenameSkipRenameRules",
  "",
);
pref(
  "extensions.zotero.__addonRef__.filenameSkipAutoMoveRenameRules",
  "",
);
pref("extensions.zotero.__addonRef__.autoRemoveEmptyFolder", false);

pref("extensions.zotero.__addonRef__.moveWithoutDeleting", false);
pref("extensions.zotero.__addonRef__.deleteSourceAfterImport", true);
pref("extensions.zotero.__addonRef__.syncAttachmentTitle", false);
pref("extensions.zotero.__addonRef__.removeDiacritics", false);
pref("extensions.zotero.__addonRef__.hideNotifications", false);
