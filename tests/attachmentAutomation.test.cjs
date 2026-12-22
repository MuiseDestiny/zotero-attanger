const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const {
  createAttachment,
  createHarness,
  createRegularItem,
} = require("./helpers/menuHarness.cjs");

let harness;

afterEach(() => {
  harness?.cleanup();
  harness = undefined;
});

test("parent modify events debounce timer ID 0 and rename a linked attachment once", async () => {
  harness = createHarness({
    baseName: "BBT-Key",
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceMs: 0,
      autoRenameOnModifyDelayEnabled: true,
      autoRenameOnModifyDelayMs: 250,
    },
  });
  const parent = createRegularItem(harness, { id: 1 });
  const attachment = createAttachment(harness, {
    id: 2,
    mode: "linked",
    parent,
    path: "/library/old.pdf",
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [parent.id]);
  await harness.notify("modify", [parent.id]);
  assert.deepEqual(harness.clock.cleared, [0]);

  await harness.clock.runAll();

  assert.deepEqual(attachment.calls.rename, ["BBT-Key.pdf"]);
  assert.equal(attachment.calls.save, 1);
  assert.deepEqual(harness.delays, [250]);
  menu.dispose();
});

test("disabled timing options ignore their configured millisecond values", async () => {
  harness = createHarness({
    baseName: "no-timing",
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceEnabled: false,
      autoRenameOnModifyDebounceMs: 1000,
      autoRenameOnModifyDelayEnabled: false,
      autoRenameOnModifyDelayMs: 250,
    },
  });
  const parent = createRegularItem(harness, { id: 3 });
  const attachment = createAttachment(harness, {
    id: 4,
    mode: "linked",
    parent,
    path: "/library/old.pdf",
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [parent.id]);
  assert.equal([...harness.clock.tasks.values()][0].at, 0);
  await harness.clock.runAll();

  assert.deepEqual(harness.delays, []);
  assert.deepEqual(attachment.calls.rename, ["no-timing.pdf"]);
  menu.dispose();
});

test("Attanger saves do not schedule a recursive modify rename", async () => {
  harness = createHarness({
    baseName: "final-key",
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceMs: 0,
    },
  });
  const parent = createRegularItem(harness, { id: 10 });
  const attachment = createAttachment(harness, {
    id: 11,
    mode: "linked",
    parent,
    path: "/library/old.pdf",
    onSave: async (item) =>
      harness.notify("modify", [item.id], {
        [item.id]: { changed: { title: "old.pdf" } },
      }),
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [parent.id]);
  await harness.clock.runAll();

  assert.deepEqual(attachment.calls.rename, ["final-key.pdf"]);
  assert.equal(attachment.calls.save, 1);
  assert.equal(harness.clock.tasks.size, 0);
  menu.dispose();
});

test("an unchanged automatic rename preserves a custom title, and the manual command can sync it", async () => {
  harness = createHarness({
    baseName: "unchanged",
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceMs: 0,
      syncAttachmentTitle: true,
    },
  });
  const parent = createRegularItem(harness, { id: 20 });
  const attachment = createAttachment(harness, {
    id: 21,
    mode: "linked",
    parent,
    path: "/library/unchanged.pdf",
    title: "Custom title",
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [parent.id]);
  await harness.clock.runAll();

  assert.equal(attachment.calls.rename.length, 0);
  assert.equal(attachment.calls.save, 0);
  assert.equal(attachment.getField("title"), "Custom title");

  harness.selectedItems = [attachment];
  const rootMenu = harness.menuRegistrations.find(
    ({ config }) => config.id === "attanger-menu",
  ).config;
  await rootMenu.children
    .find((child) => child.id === "attanger-rename-attachment")
    .commandListener();

  assert.equal(attachment.calls.rename.length, 0);
  assert.equal(attachment.getField("title"), "unchanged.pdf");
  menu.dispose();
});

function openTitleEditor(attachment) {
  const editor = {
    item: attachment,
    titleField: { focused: true, value: attachment.getField("title") },
    async blurOpenField() {
      if (!this.titleField.focused) return;
      this.titleField.focused = false;
      attachment.setField("title", this.titleField.value);
      await attachment.saveTx();
    },
  };
  Zotero.getMainWindows = () => [
    {
      document: {
        getElementById: () => null,
        activeElement: {
          closest: (selector) =>
            selector === "item-pane-header" ? editor : null,
        },
      },
    },
  ];
  return editor;
}

test("an added PDF keeps its synced title when the focused editor later blurs", async () => {
  harness = createHarness({
    autoRenameFiles: true,
    baseName: "Paper",
    prefs: { workMode: "stored", syncAttachmentTitle: true },
  });
  const attachment = createAttachment(harness, {
    mode: "imported",
    parent: createRegularItem(harness),
    path: "/storage/PAPER001/Paper.pdf",
    title: "PDF",
  });
  const menu = new harness.module.default();
  const editor = openTitleEditor(attachment);

  await harness.notify("add", [attachment.id]);
  await harness.clock.runAll();
  assert.deepEqual(attachment.calls.rename, []);
  assert.equal(attachment.getField("title"), "Paper.pdf");
  assert.equal(editor.titleField.focused, true);

  await editor.blurOpenField();
  assert.equal(attachment.getField("title"), "Paper.pdf");
  menu.dispose();
});

for (const [scenario, draft] of [
  ["refreshes an untouched title editor", null],
  ["preserves an in-progress edit", "Supplementary material"],
]) {
  test(`automatic linked rename ${scenario}`, async () => {
    harness = createHarness({
      baseName: "Updated",
      prefs: { autoRenameOnModify: true, autoRenameOnModifyDebounceMs: 0 },
    });
    const parent = createRegularItem(harness);
    const attachment = createAttachment(harness, {
      mode: "linked",
      parent,
      path: "/library/old.pdf",
      title: "PDF",
    });
    const menu = new harness.module.default();
    const editor = openTitleEditor(attachment);
    if (draft) editor.titleField.value = draft;

    await harness.notify("modify", [parent.id]);
    await harness.clock.runAll();
    assert.deepEqual(attachment.calls.rename, ["Updated.pdf"]);
    assert.equal(attachment.getField("title"), "Updated.pdf");
    assert.equal(editor.titleField.focused, true);

    await editor.blurOpenField();
    assert.equal(attachment.getField("title"), draft ?? "Updated.pdf");
    menu.dispose();
  });
}

for (const command of ["rename-move-attachment", "rename-attachment"]) {
  test(`${command} saves the open title editor before syncing an already named stored PDF`, async () => {
    harness = createHarness({
      baseName: "Existing filename",
      prefs: { workMode: "stored", syncAttachmentTitle: true },
    });
    const parent = createRegularItem(harness);
    const attachment = createAttachment(harness, {
      mode: "imported",
      parent,
      path: "/storage/PAPER001/Existing filename.pdf",
      title: "PDF",
    });
    const editor = openTitleEditor(attachment);
    harness.selectedItems = [attachment];
    const menu = new harness.module.default();
    const rootMenu = harness.menuRegistrations.find(
      ({ config }) => config.id === "attanger-menu",
    ).config;

    await rootMenu.children
      .find((child) => child.id === `attanger-${command}`)
      .commandListener();
    assert.equal(attachment.getField("title"), "Existing filename.pdf");

    assert.equal(editor.titleField.focused, false);
    await editor.blurOpenField(); // Opening the PDF blurs a still-open editor.
    assert.equal(attachment.getField("title"), "Existing filename.pdf");
    assert.deepEqual(attachment.calls.rename, []);
    menu.dispose();
  });
}

test("native renaming ignores reading timestamps when Attanger syncs attachment titles", async () => {
  harness = createHarness({ prefs: { syncAttachmentTitle: true } });
  const parent = createRegularItem(harness, { id: 40 });
  const secondParent = createRegularItem(harness, { id: 41 });
  const attachment = createAttachment(harness, { id: 42, parent });
  const seen = [];
  Zotero.Notifier.registerObserver(
    { notify: (_event, _type, _ids, data) => seen.push(data) },
    ["item"],
    "autoRenameFileFromParent",
    150,
  );
  const menu = new harness.module.default();

  const timestampChange = { dateModified: "2026-12-03 09:00:00" };
  await harness.notify("modify", [parent.id, secondParent.id, attachment.id], {
    [parent.id]: { changed: timestampChange },
    [secondParent.id]: { changed: { ...timestampChange, title: "Old title" } },
    [attachment.id]: { changed: timestampChange },
  });
  assert.equal(seen[0][parent.id].skipRenameFile, true);
  assert.equal(seen[0][secondParent.id].skipRenameFile, undefined);
  assert.equal(seen[0][attachment.id].skipRenameFile, undefined);

  harness.setPref("syncAttachmentTitle", false);
  await harness.notify("modify", [parent.id], {
    [parent.id]: { changed: timestampChange },
  });
  assert.equal(seen[1][parent.id].skipRenameFile, undefined);
  menu.dispose();
});

test("opening and closing a linked PDF does not schedule a rename for its reading state", async () => {
  harness = createHarness({
    baseName: "would-rename",
    prefs: { autoRenameOnModify: true, syncAttachmentTitle: true },
  });
  const parent = createRegularItem(harness, { id: 22 });
  const attachment = createAttachment(harness, {
    id: 23,
    mode: "linked",
    parent,
    path: "/library/original.pdf",
    title: "Custom title",
  });
  const menu = new harness.module.default();

  await harness.notify("open", [attachment.id], {}, "file");
  await harness.notify("modify", [attachment.id], {
    [attachment.id]: { changed: {} },
  });
  await harness.notify("close", [attachment.id], {}, "file");
  await harness.notify("modify", [attachment.id]);

  assert.equal(harness.clock.tasks.size, 0);
  assert.deepEqual(attachment.calls.rename, []);
  assert.equal(attachment.getField("title"), "Custom title");
  menu.dispose();
});

test("editing an attachment title still renames the linked PDF when the filename changes", async () => {
  harness = createHarness({
    formatFilename: (_item, { attachmentTitle }) => attachmentTitle,
    prefs: { autoRenameOnModify: true, syncAttachmentTitle: true },
  });
  const parent = createRegularItem(harness, { id: 24 });
  const attachment = createAttachment(harness, {
    id: 25,
    mode: "linked",
    parent,
    path: "/library/original.pdf",
    title: "New title",
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [attachment.id], {
    [attachment.id]: { changed: { title: "" } },
  });
  await harness.clock.runAll();

  assert.deepEqual(attachment.calls.rename, ["New title.pdf"]);
  assert.equal(attachment.getField("title"), "New title.pdf");
  menu.dispose();
});

test("invalid filename rules are logged and do not abort modify renaming", async () => {
  harness = createHarness({
    baseName: "valid-result",
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceMs: 0,
      filenameSkipAutoMoveRenameRules: "[",
    },
  });
  const parent = createRegularItem(harness, { id: 30 });
  const attachment = createAttachment(harness, {
    id: 31,
    mode: "linked",
    parent,
    path: "/library/old.pdf",
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [parent.id]);
  await harness.clock.runAll();

  assert.deepEqual(attachment.calls.rename, ["valid-result.pdf"]);
  assert.ok(
    harness.logs.some((entry) => entry[0] === "Invalid filename matching rule"),
  );
  menu.dispose();
});

test("removeDiacritics converts the final base name after prefix rules", async () => {
  const acute = "\u0301";
  harness = createHarness({
    baseName: `re${acute}sume${acute} e${acute}tude`,
    // Zotero's utility maps precomposed characters but does not normalize NFD.
    removeDiacritics: (value) => value.replace(/é/g, "e"),
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceMs: 0,
      filenameAsPrefixRules: `^pre${acute}print$`,
      removeDiacritics: true,
    },
  });
  const parent = createRegularItem(harness, { id: 32 });
  const attachment = createAttachment(harness, {
    id: 33,
    mode: "linked",
    parent,
    path: `/library/pre${acute}print.pdf`,
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [parent.id]);
  await harness.clock.runAll();

  assert.deepEqual(attachment.calls.rename, ["preprint_resume etude.pdf"]);
  menu.dispose();
});

test("add processing deduplicates a parent and its directly-notified attachment", async () => {
  harness = createHarness();
  const parent = createRegularItem(harness, { id: 40 });
  const attachment = createAttachment(harness, {
    id: 41,
    mode: "imported",
    parent,
  });
  const menu = new harness.module.default();
  const processed = [];
  menu.processAddedAttachment = async (item) => processed.push(item.id);

  await menu.processAddedItems([parent.id, attachment.id]);

  assert.deepEqual(processed, [attachment.id]);
  menu.dispose();
});

test("automatic attachment processing reads the notification preference after the debounce", async () => {
  harness = createHarness({
    autoRenameFiles: true,
    prefs: { workMode: "stored" },
  });
  const parent = createRegularItem(harness);
  const menu = new harness.module.default();
  for (const hidden of [true, false]) {
    const attachment = createAttachment(harness, {
      id: hidden ? 41 : 42,
      mode: "imported",
      parent,
      path: `/storage/${hidden ? "HIDDEN01" : "SHOWN001"}/paper.pdf`,
    });
    await harness.notify("add", [attachment.id]);
    harness.setPref("hideNotifications", hidden);
    await harness.clock.runAll();
    assert.deepEqual(attachment.calls.rename, ["renamed.pdf"]);
    assert.equal(harness.calls.progressWindows.length, hidden ? 0 : 1);
  }
  assert.equal(harness.calls.progressWindows[0].shown, 1);
  menu.dispose();
});

test("automatic rename failures still warn with routine notifications hidden", async () => {
  harness = createHarness({
    autoRenameFiles: true,
    prefs: {
      workMode: "stored",
      autoRenameOnModify: true,
      hideNotifications: true,
    },
  });
  const parent = createRegularItem(harness);
  const attachment = createAttachment(harness, {
    mode: "linked",
    parent,
    path: "/library/old.pdf",
    renameResult: false,
  });
  const menu = new harness.module.default();
  await harness.notify("modify", [parent.id]);
  await harness.clock.runAll();
  assert.equal(harness.calls.progressWindows.length, 1);
  assert.equal(
    harness.calls.progressWindows[0].lines[0].text,
    "zoteroattanger-rename-linked-attachment-error",
  );

  attachment.renameAttachmentFile = async () => {
    throw new Error("Permission denied");
  };
  await harness.notify("add", [attachment.id]);
  await harness.clock.runAll();
  assert.equal(harness.calls.progressWindows.length, 2);
  assert.equal(
    harness.calls.progressWindows[1].lines[0].text,
    "zoteroattanger-auto-process-error",
  );
  menu.dispose();
});

test("separate add notifications are debounced into one batch", async () => {
  harness = createHarness();
  const parent = createRegularItem(harness, { id: 50 });
  const attachment = createAttachment(harness, {
    id: 51,
    mode: "imported",
    parent,
  });
  const menu = new harness.module.default();
  const batches = [];
  menu.processAddedItems = async (ids) => batches.push(ids);

  await harness.notify("add", [parent.id]);
  await harness.notify("add", [attachment.id]);
  await harness.clock.runAll();

  assert.equal(batches.length, 1);
  assert.deepEqual(new Set(batches[0]), new Set([parent.id, attachment.id]));
  menu.dispose();
});

test("trashing a queued attachment cancels add-time processing", async () => {
  harness = createHarness();
  const parent = createRegularItem(harness, { id: 52 });
  const attachment = createAttachment(harness, {
    id: 53,
    mode: "imported",
    parent,
  });
  const menu = new harness.module.default();
  const processed = [];
  menu.processAddedAttachment = async (item) => processed.push(item.id);

  await harness.notify("add", [parent.id, attachment.id]);
  attachment.deleted = true;
  await harness.notify("trash", [attachment.id]);
  await harness.clock.runAll();

  assert.deepEqual(processed, []);
  assert.equal(harness.clock.tasks.size, 0);
  menu.dispose();
});

test("trashing a queued parent cancels processing for its child attachments", async () => {
  harness = createHarness();
  const parent = createRegularItem(harness, { id: 54 });
  const attachment = createAttachment(harness, {
    id: 55,
    mode: "imported",
    parent,
  });
  const menu = new harness.module.default();
  const processed = [];
  menu.processAddedAttachment = async (item) => processed.push(item.id);

  await harness.notify("add", [parent.id]);
  parent.deleted = true;
  await harness.notify("trash", [parent.id]);
  await harness.clock.runAll();

  assert.deepEqual(processed, []);
  assert.equal(menu.pendingAddedItemIDs.size, 0);
  assert.ok(parent.attachmentIDs.includes(attachment.id));
  menu.dispose();
});

test("trash during fileExists prevents an in-flight add batch from processing", async () => {
  let releaseFileExists;
  let fileExistsStarted;
  const fileExistsGate = new Promise((resolve) => {
    releaseFileExists = resolve;
  });
  const started = new Promise((resolve) => {
    fileExistsStarted = resolve;
  });
  harness = createHarness();
  const parent = createRegularItem(harness, { id: 56 });
  const attachment = createAttachment(harness, {
    id: 57,
    mode: "imported",
    parent,
    fileExists: async () => {
      fileExistsStarted();
      await fileExistsGate;
      return true;
    },
  });
  const menu = new harness.module.default();
  const processed = [];
  menu.processAddedAttachment = async (item) => processed.push(item.id);
  menu.pendingAddedItemIDs.add(attachment.id);

  const flush = menu.flushAddedItems();
  await started;
  attachment.deleted = true;
  await harness.notify("trash", [attachment.id]);
  releaseFileExists();
  await flush;

  assert.deepEqual(processed, []);
  menu.dispose();
});

test("trash cancels a pending rename-on-modify timer", async () => {
  harness = createHarness({
    baseName: "should-not-run",
    prefs: {
      autoRenameOnModify: true,
      autoRenameOnModifyDebounceMs: 1000,
    },
  });
  const parent = createRegularItem(harness, { id: 58 });
  const attachment = createAttachment(harness, {
    id: 59,
    mode: "linked",
    parent,
    path: "/library/original.pdf",
  });
  const menu = new harness.module.default();

  await harness.notify("modify", [attachment.id], {
    [attachment.id]: { changed: { title: "Old title" } },
  });
  assert.equal(harness.clock.tasks.size, 1);
  attachment.deleted = true;
  await harness.notify("trash", [attachment.id]);
  await harness.clock.runAll();

  assert.deepEqual(attachment.calls.rename, []);
  assert.equal(harness.clock.tasks.size, 0);
  menu.dispose();
});

test("only imported attachments enter automatic move while linked files retain add-time rename eligibility", async () => {
  harness = createHarness({
    directories: ["/dest"],
    prefs: { autoMove: true, destDir: "/dest", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, { id: 60 });
  const imported = createAttachment(harness, {
    id: 61,
    mode: "imported",
    parent,
    path: "/dest/imported.pdf",
  });
  const linked = createAttachment(harness, {
    id: 62,
    mode: "linked",
    parent,
    path: "/dest/linked.pdf",
  });
  const menu = new harness.module.default();

  await menu.processAddedAttachment(imported);
  await menu.processAddedAttachment(linked);

  assert.deepEqual(harness.calls.copy, []);
  assert.deepEqual(harness.calls.newItems, []);
  assert.equal(imported.isImportedAttachment(), true);
  assert.equal(linked.isLinkedFileAttachment(), true);
  assert.equal(await imported.getFilePathAsync(), "/dest/imported.pdf");
  assert.equal(await linked.getFilePathAsync(), "/dest/linked.pdf");
  menu.dispose();
});

test("standalone imported PDFs remain untouched when automatic recognition is disabled", async () => {
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/standalone.pdf"],
    autoRenameFiles: true,
    prefs: {
      autoMove: true,
      autoRecognizeImportedPDF: false,
      destDir: "/dest",
      subfolderFormat: "",
    },
  });
  const attachment = createAttachment(harness, {
    id: 63,
    mode: "imported",
    path: "/source/standalone.pdf",
  });
  const menu = new harness.module.default();

  await menu.processAddedAttachment(attachment);

  assert.deepEqual(harness.calls.recognize, []);
  assert.deepEqual(attachment.calls.rename, []);
  assert.deepEqual(harness.calls.copy, []);
  assert.deepEqual(harness.calls.newItems, []);
  menu.dispose();
});

test("enabled automatic recognition creates the parent before rename and move", async () => {
  harness = createHarness({
    baseName: "Recognized-Key",
    directories: ["/source", "/dest"],
    files: ["/source/standalone.pdf"],
    autoRenameFiles: true,
    prefs: {
      autoMove: true,
      destDir: "/dest",
      subfolderFormat: "",
    },
    recognizeItems: async ([item], currentHarness) => {
      const parent = createRegularItem(currentHarness, { id: 65 });
      item.parentItemID = parent.id;
      item.parentItem = parent;
      item.topLevelItem = parent;
      parent.attachmentIDs.push(item.id);
    },
  });
  const attachment = createAttachment(harness, {
    id: 64,
    mode: "imported",
    path: "/source/standalone.pdf",
  });
  const menu = new harness.module.default();

  await menu.processAddedAttachment(attachment);

  assert.deepEqual(harness.calls.recognize, [[attachment.id]]);
  assert.deepEqual(attachment.calls.rename, ["Recognized-Key.pdf"]);
  assert.equal(harness.calls.copy.length, 1);
  assert.equal(harness.calls.copy[0][0], "/source/Recognized-Key.pdf");
  assert.equal(harness.calls.move[0][1], "/dest/Recognized-Key.pdf");
  assert.deepEqual(harness.calls.copyOptions, [{ noOverwrite: true }]);
  assert.deepEqual(harness.calls.moveOptions, [{ noOverwrite: true }]);
  menu.dispose();
});

test("automatic recognition failure leaves a standalone PDF untouched", async () => {
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/unrecognized.pdf"],
    autoRenameFiles: true,
    prefs: {
      autoMove: true,
      autoRecognizeImportedPDF: true,
      destDir: "/dest",
    },
  });
  const attachment = createAttachment(harness, {
    id: 66,
    mode: "imported",
    path: "/source/unrecognized.pdf",
  });
  const menu = new harness.module.default();

  await menu.processAddedAttachment(attachment);

  assert.deepEqual(harness.calls.recognize, [[attachment.id]]);
  assert.deepEqual(attachment.calls.rename, []);
  assert.deepEqual(harness.calls.copy, []);
  assert.deepEqual(harness.calls.newItems, []);
  menu.dispose();
});

test("PDF recognition timeout returns control to the caller", async () => {
  harness = createHarness({
    pdfWorkerEnqueue: () => new Promise(() => {}),
  });

  const recognition = harness.module.getPDFData("/source/stalled.pdf");
  const rejection = assert.rejects(recognition, /PDF recognizer timed out/);
  await harness.clock.runAll();

  await rejection;
  assert.ok(
    harness.logs.some(
      ([entry]) => entry instanceof Error && /timed out/.test(entry.message),
    ),
  );
});

test("automatic processing renames imported files before moving them into the shared destination", async () => {
  harness = createHarness({
    baseName: "Parent-Key",
    directories: ["/source", "/dest"],
    files: ["/source/translation.pdf"],
    autoRenameFiles: true,
    prefs: { autoMove: true, destDir: "/dest", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, { id: 67 });
  const attachment = createAttachment(harness, {
    id: 68,
    mode: "imported",
    parent,
    path: "/source/translation.pdf",
  });
  const menu = new harness.module.default();

  await menu.processAddedAttachment(attachment);

  assert.deepEqual(attachment.calls.rename, ["Parent-Key.pdf"]);
  assert.equal(harness.calls.copy.length, 1);
  assert.equal(harness.calls.copy[0][0], "/source/Parent-Key.pdf");
  assert.equal(harness.calls.move[0][1], "/dest/Parent-Key.pdf");
  assert.deepEqual(harness.calls.copyOptions, [{ noOverwrite: true }]);
  assert.deepEqual(harness.calls.moveOptions, [{ noOverwrite: true }]);
  assert.equal(harness.calls.newItems[0].currentPath, "/dest/Parent-Key.pdf");
  menu.dispose();
});

test("multiple imported PDFs keep distinct linked paths and are not processed twice", async () => {
  harness = createHarness({
    baseName: "Parent-Key",
    directories: ["/storage/first", "/storage/second", "/dest"],
    files: [
      "/dest/Parent-Key.pdf",
      "/storage/first/mono.pdf",
      "/storage/second/dual.pdf",
    ],
    autoRenameFiles: true,
    notifyOnCreatedItemSave: true,
    notifyCreatedItemWithParent: true,
    rejectExistingCopy: true,
    prefs: { autoMove: true, destDir: "/dest", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, { id: 69 });
  createAttachment(harness, {
    id: 70,
    mode: "linked",
    parent,
    path: "/dest/Parent-Key.pdf",
  });
  const mono = createAttachment(harness, {
    id: 71,
    mode: "imported",
    parent,
    path: "/storage/first/mono.pdf",
  });
  const dual = createAttachment(harness, {
    id: 72,
    mode: "imported",
    parent,
    path: "/storage/second/dual.pdf",
  });
  const menu = new harness.module.default();

  await menu.processAddedAttachment(mono);
  await menu.processAddedAttachment(dual);
  await harness.clock.runAll();

  assert.deepEqual(
    harness.calls.newItems.map((item) => item.currentPath),
    ["/dest/Parent-Key_1.pdf", "/dest/Parent-Key_2.pdf"],
  );
  assert.deepEqual(
    harness.calls.newItems.map((item) => item.renameCalls),
    [[], []],
  );
  assert.equal(
    new Set([
      "/dest/Parent-Key.pdf",
      ...harness.calls.newItems.map((item) => item.currentPath),
    ]).size,
    3,
  );
  menu.dispose();
});

test("recreating and disposing Menu leaves one notifier and clears pending timers", async () => {
  harness = createHarness();
  const first = new harness.module.default();
  await harness.notify("add", [1]);
  assert.equal(harness.clock.tasks.size, 1);

  const second = new harness.module.default();

  assert.equal(first.disposed, true);
  assert.equal(harness.clock.tasks.size, 0);
  assert.equal(harness.observers.size, 1);
  assert.equal(harness.calls.unregister.length, 1);

  second.dispose();
  assert.equal(harness.observers.size, 0);
});

test("concurrent moves of the same source path copy and convert only once", async () => {
  let releaseCopy;
  let copyStarted;
  const copyGate = new Promise((resolve) => {
    releaseCopy = resolve;
  });
  const started = new Promise((resolve) => {
    copyStarted = resolve;
  });
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/paper.pdf"],
    prefs: { autoMove: true, destDir: "/dest", subfolderFormat: "" },
    ioCopy: async (_source, destination, currentHarness) => {
      copyStarted();
      await copyGate;
      currentHarness.files.add(destination);
    },
  });
  const parent = createRegularItem(harness, { id: 70 });
  const attachment = createAttachment(harness, {
    id: 71,
    mode: "imported",
    parent,
    path: "/source/paper.pdf",
  });

  const firstMove = harness.module.moveFile(attachment);
  await started;
  const secondResult = await harness.module.moveFile(attachment);
  releaseCopy();
  const firstResult = await firstMove;

  assert.equal(secondResult, undefined);
  assert.ok(firstResult);
  assert.equal(harness.calls.copy.length, 1);
  assert.equal(harness.calls.newItems.length, 1);
  assert.equal(attachment.calls.erase, 1);
});

test("trash during automatic copy keeps the source and removes the partial destination", async () => {
  let releaseCopy;
  let copyStarted;
  const copyGate = new Promise((resolve) => {
    releaseCopy = resolve;
  });
  const started = new Promise((resolve) => {
    copyStarted = resolve;
  });
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/trash-race.pdf"],
    prefs: { autoMove: true, destDir: "/dest", subfolderFormat: "" },
    ioCopy: async (_source, destination, currentHarness) => {
      copyStarted();
      await copyGate;
      currentHarness.files.add(destination);
    },
  });
  const parent = createRegularItem(harness, { id: 72 });
  const attachment = createAttachment(harness, {
    id: 73,
    mode: "imported",
    parent,
    path: "/source/trash-race.pdf",
  });
  const menu = new harness.module.default();

  const processing = menu.processAddedAttachment(attachment);
  await started;
  attachment.deleted = true;
  await harness.notify("trash", [attachment.id]);
  releaseCopy();
  await processing;

  assert.equal(harness.files.has("/source/trash-race.pdf"), true);
  assert.equal(harness.files.has("/dest/trash-race.pdf"), false);
  assert.equal(harness.calls.progressWindows.length, 0);
  assert.equal(harness.calls.newItems.length, 0);
  assert.equal(attachment.calls.erase, 0);
  menu.dispose();
});

test("the delete emitted by a successful linked-file conversion does not cancel itself", async () => {
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/normal.pdf"],
    prefs: { autoMove: true, destDir: "/dest", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, { id: 74 });
  const attachment = createAttachment(harness, {
    id: 75,
    mode: "imported",
    parent,
    path: "/source/normal.pdf",
    onErase: async (item) => harness.notify("delete", [item.id]),
  });
  const menu = new harness.module.default();
  menu.autoProcessRunning = true;

  await menu.processAddedAttachment(attachment);

  assert.equal(harness.calls.newItems.length, 1);
  assert.equal(attachment.calls.erase, 1);
  assert.equal(menu.cancelledAutomaticItemIDs.has(attachment.id), false);
  menu.autoProcessRunning = false;
  menu.dispose();
});

test("move failures are reported once with routine notifications hidden and do not retry", async () => {
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/fail.pdf"],
    prefs: { destDir: "/dest", subfolderFormat: "", hideNotifications: true },
    ioCopy: async () => {
      throw new Error("copy failed");
    },
    copyFallback: () => {
      throw new Error("fallback failed");
    },
  });
  const parent = createRegularItem(harness, { id: 80 });
  const attachment = createAttachment(harness, {
    id: 81,
    mode: "imported",
    parent,
    path: "/source/fail.pdf",
  });

  const result = await harness.module.moveFile(attachment);

  assert.equal(result, undefined);
  assert.equal(harness.calls.copy.length, 1);
  assert.equal(harness.calls.copyFallback.length, 1);
  assert.equal(harness.calls.newItems.length, 0);
  assert.equal(harness.calls.progressWindows.length, 1);
  const [notice] = harness.calls.progressWindows;
  assert.equal(notice.lines[0].text, "zoteroattanger-move-error");
  assert.equal(notice.shown, 1);
  assert.ok(harness.logs.some(([text]) => text === "Attachment move failed"));
});

test("a missing automatic destination warns, while manual selection and cancellation stay quiet", async () => {
  const path = "/source/paper.pdf";
  harness = createHarness({
    files: [path],
    prefs: { workMode: "linked", destDir: "", hideNotifications: true },
  });
  const parent = createRegularItem(harness);
  const attachment = createAttachment(harness, { mode: "linked", parent, path });
  let pickerCalls = 0;
  let accept = false;
  window.FilePicker = class {
    returnOK = 1;
    file = "/dest";
    init() {}
    appendFilters() {}
    show() {
      pickerCalls++;
      return accept ? this.returnOK : 0;
    }
  };

  assert.equal(await harness.module.moveFile(attachment, { silent: true }), undefined);
  assert.equal(pickerCalls, 0);
  assert.equal(harness.calls.progressWindows.length, 1);
  assert.equal(
    harness.calls.progressWindows[0].lines[0].text,
    "zoteroattanger-dir-not-set-destDir",
  );
  assert.equal(await harness.module.moveFile(attachment), undefined);
  assert.equal(pickerCalls, 1);
  assert.deepEqual(harness.calls.copy, []);

  accept = true;
  assert.equal(await harness.module.moveFile(attachment), attachment);
  assert.equal(pickerCalls, 2);
  assert.equal(await attachment.getFilePathAsync(), "/dest/paper.pdf");
  assert.equal(harness.calls.progressWindows.length, 1);
});

test("an identical existing destination still receives a unique attachment path", async () => {
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/paper.pdf", "/dest/paper.pdf"],
    md5: () => "same-content",
    prefs: { destDir: "/dest", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, { id: 90 });
  const source = createAttachment(harness, {
    id: 91,
    mode: "imported",
    parent,
    path: "/source/paper.pdf",
  });
  const linked = createAttachment(harness, {
    id: 92,
    mode: "linked",
    parent,
    path: "/dest/paper.pdf",
  });

  const result = await harness.module.moveFile(source, { silent: true });

  assert.notEqual(result, linked);
  assert.equal(harness.calls.copy.length, 1);
  assert.equal(harness.calls.copy[0][0], "/source/paper.pdf");
  assert.equal(harness.calls.move[0][1], "/dest/paper_1.pdf");
  assert.deepEqual(harness.calls.copyOptions, [{ noOverwrite: true }]);
  assert.deepEqual(harness.calls.moveOptions, [{ noOverwrite: true }]);
  assert.equal(harness.calls.newItems.length, 1);
  assert.equal(result.currentPath, "/dest/paper_1.pdf");
});

test("manual move uses the plural collection API when the singular API was removed", async () => {
  harness = createHarness({
    directories: ["/source", "/dest"],
    files: ["/source/paper.pdf"],
    prefs: { destDir: "/dest", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, { id: 93 });
  const attachment = createAttachment(harness, {
    id: 94,
    mode: "imported",
    parent,
    path: "/source/paper.pdf",
  });
  harness.selectedItems = [attachment];
  harness.selectedCollection = { id: 12, name: "Research" };
  global.ZoteroPane.getSelectedCollections = () => [harness.selectedCollection];
  global.ZoteroPane.getSelectedCollection = () => {
    throw new Error(
      "ZoteroPane.getSelectedCollection() was removed -- use ZoteroPane.getSelectedCollections()",
    );
  };
  const menu = new harness.module.default();
  const rootMenu = harness.menuRegistrations.find(
    ({ type, config }) => type === "item" && config.id === "attanger-menu",
  ).config;
  const moveAttachment = rootMenu.children.find(
    (child) => child.id === "attanger-move-attachment",
  );

  await moveAttachment.commandListener();

  assert.equal(harness.calls.newItems.length, 1);
  assert.equal(attachment.calls.erase, 1);
  menu.dispose();
});

test("Match Attanger Attachment creates links instead of imported copies", async () => {
  harness = createHarness({
    baseName: "Expected",
    directories: ["/source"],
    files: ["/source/Expected.pdf"],
    prefs: { fileTypes: "pdf", sourceDir: "/source", subfolderFormat: "" },
  });
  const parent = createRegularItem(harness, {
    id: 100,
    fileBaseName: "Expected",
  });
  const linkedResult = createAttachment(harness, {
    id: 101,
    mode: "linked",
    parent,
    path: "/source/Expected.pdf",
  });
  parent.attachmentIDs = [];
  harness.items.delete(linkedResult.id);
  harness.selectedItems = [parent];
  const menu = new harness.module.default();
  const rootMenu = harness.menuRegistrations.find(
    ({ type, config }) => type === "item" && config.id === "attanger-menu",
  ).config;
  const exactMatch = rootMenu.children.find(
    (child) => child.label === "zoteroattanger-match-attanger-attachment",
  );
  global.Zotero.Attachments.linkFromFile = async (input) => {
    harness.calls.linkFromFile.push(input);
    return linkedResult;
  };

  await exactMatch.commandListener();

  assert.equal(harness.calls.linkFromFile.length, 1);
  assert.equal(harness.calls.importFromFile.length, 0);
  menu.dispose();
});

// Zotero 10.0.10 renameFiles.mjs calls setAutoAttachmentTitle even when
// renameAttachmentFile returns true without changing the path.
function nativeTitleHarness(syncAttachmentTitle) {
  harness = createHarness({
    autoRenameFiles: true,
    baseName: "Paper",
    prefs: { workMode: "stored", syncAttachmentTitle },
  });
  ztoolkit.Patch = class {
    setData({ target, funcSign, patcher }) {
      const original = target[funcSign];
      target[funcSign] = patcher(original);
      this.unpatch = () => (target[funcSign] = original);
      return this;
    }
  };
  Zotero.Item.prototype.setAutoAttachmentTitle = function () {
    this.setField("title", "PDF");
  };
  const attachment = new Zotero.Item("attachment");
  attachment.fromJSON({
    parentItemID: createRegularItem(harness).id,
    linkMode: "imported_file",
    path: "/storage/PAPER001/Paper.pdf",
    title: "PDF",
  });
  harness.writeFile(attachment.attachmentPath, "test PDF");
  return attachment;
}

async function nativeMetadataRename(item, name) {
  const oldName = item.attachmentFilename;
  await item.renameAttachmentFile(name, { updateTitle: false, unique: true });
  if (item.getField("title") === oldName) {
    item.setAutoAttachmentTitle();
    await item.saveTx();
  }
}

for (const sync of [false, true]) {
  for (const filename of ["Paper.pdf", "Revised.pdf"]) {
    test(`native metadata rename to ${filename} retains the synced PDF title (sync=${sync})`, async () => {
      const item = nativeTitleHarness(sync);
      await item.saveTx();
      const menu = new harness.module.default();
      harness.selectedItems = [item];
      const root = harness.menuRegistrations.find(
        ({ config }) => config.id === "attanger-menu",
      ).config;
      await root.children
        .find((child) => child.id === "attanger-rename-attachment")
        .commandListener();
      assert.equal(item.getField("title"), "Paper.pdf");
      await nativeMetadataRename(item, filename);
      assert.equal(item.attachmentFilename, filename);
      assert.equal(item.getField("title"), filename);
      menu.dispose();
    });
  }
}

test("overlapping native metadata updates keep the synced title after import", async () => {
  const item = nativeTitleHarness(false);
  await item.saveTx();
  const menu = new harness.module.default();
  await harness.notify("add", [item.id]);
  await harness.clock.runAll();
  assert.equal(item.getField("title"), "Paper.pdf");
  await Promise.all([
    nativeMetadataRename(item, "Paper.pdf"),
    nativeMetadataRename(item, "Paper.pdf"),
  ]);
  assert.equal(item.getField("title"), "Paper.pdf");
  item.setAutoAttachmentTitle();
  assert.equal(item.getField("title"), "PDF");
  menu.dispose();
});

test("explicit title resets, custom titles and plugin disposal retain native behavior", async () => {
  const item = nativeTitleHarness(true);
  await item.saveTx();
  new harness.module.default();
  const menu = new harness.module.default();
  item.setField("title", "Custom.pdf");
  await nativeMetadataRename(item, "Other.pdf");
  assert.equal(item.getField("title"), "Custom.pdf");
  item.setField("title", "Other.pdf");
  await item.renameAttachmentFile("Other.pdf", {
    updateTitle: false,
    unique: true,
  });
  item.setAutoAttachmentTitle({ forceFirstOfType: true });
  assert.equal(item.getField("title"), "PDF");
  menu.dispose();
  item.setField("title", "Other.pdf");
  await nativeMetadataRename(item, "Other.pdf");
  assert.equal(item.getField("title"), "PDF");
});
