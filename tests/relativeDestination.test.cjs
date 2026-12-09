const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const esbuild = require("esbuild");
const {
  createAttachment,
  createHarness,
  createRegularItem,
  PREF_PREFIX,
} = require("./helpers/menuHarness.cjs");

const original = "/storage/PAPER001/paper.pdf";
const target = "/cloud/Attanger/Archives/paper.pdf";
let harness;

afterEach(() => {
  harness?.cleanup();
  harness = undefined;
});

function setup(options = {}) {
  harness = createHarness({
    ...options,
    directories: [
      "/cloud",
      "/other-cloud",
      "/dest",
      "/storage/PAPER001",
      ...(options.directories || []),
    ],
    fileContents: { [original]: "PDF bytes", ...options.fileContents },
    prefs: {
      workMode: "linked",
      destRelativeToZotero: true,
      relativeDestDir: "Attanger/Archives",
      ...options.prefs,
    },
  });
  Zotero.Prefs.set("baseAttachmentPath", "/cloud");
  Zotero.Prefs.set("saveRelativeAttachmentPath", true);
  return createAttachment(harness, {
    key: "PAPER001",
    path: original,
    mode: "imported",
    parent: createRegularItem(harness),
    ...options.attachment,
  });
}

test("external link moves follow the current Zotero root and create the destination subdirectory as needed", async () => {
  const first = setup({
    directories: ["/storage/PAPER002"],
    fileContents: { "/storage/PAPER002/another.pdf": "another PDF" },
  });
  const firstLink = await harness.module.moveFile(first);
  assert.equal(
    firstLink?.attachmentPath,
    "attachments:Attanger/Archives/paper.pdf",
  );
  assert.equal(await firstLink.getFilePathAsync(), target);
  assert.equal(harness.fileContents.get(target)?.toString(), "PDF bytes");
  assert.equal(harness.files.has(original), false);

  Zotero.Prefs.set("baseAttachmentPath", "/other-cloud");
  const second = createAttachment(harness, {
    id: 22,
    key: "PAPER002",
    path: "/storage/PAPER002/another.pdf",
    mode: "imported",
    parent: first.parentItem,
  });
  const secondLink = await harness.module.moveFile(second);
  const secondPath = "/other-cloud/Attanger/Archives/another.pdf";
  assert.equal(
    secondLink?.attachmentPath,
    "attachments:Attanger/Archives/another.pdf",
  );
  assert.equal(await secondLink.getFilePathAsync(), secondPath);
  assert.equal(harness.fileContents.get(secondPath)?.toString(), "another PDF");
  assert.equal(harness.prefs.get(`${PREF_PREFIX}.destDir`), "/dest");
});

test("localized item types become subfolders in the linked attachment path", async () => {
  const template = '{{itemType localize="true"}}';
  const attachment = setup({
    prefs: { subfolderFormat: template },
    formatFilename(item, { formatString }) {
      assert.equal(item.itemType, "book");
      assert.equal(formatString, template);
      return "图书";
    },
  });
  attachment.parentItem.itemType = "book";

  const link = await harness.module.moveFile(attachment);
  const targetPath = "/cloud/Attanger/Archives/图书/paper.pdf";
  assert.equal(
    link?.attachmentPath,
    "attachments:Attanger/Archives/图书/paper.pdf",
  );
  assert.equal(await link.getFilePathAsync(), targetPath);
  assert.equal(harness.fileContents.get(targetPath)?.toString(), "PDF bytes");
});

test("an existing link in the destination is made relative without copying its file", async () => {
  const attachment = setup({
    directories: ["/cloud/Attanger", "/cloud/Attanger/Archives"],
    fileContents: { [target]: "linked PDF" },
    attachment: { mode: "linked", path: target },
  });
  assert.equal(await harness.module.moveFile(attachment), attachment);
  assert.equal(
    attachment.attachmentPath,
    "attachments:Attanger/Archives/paper.pdf",
  );
  assert.equal(await attachment.getFilePathAsync(), target);
  assert.deepEqual(harness.calls.copy, []);
  assert.deepEqual(harness.calls.remove, []);
});

test("external copy uses the absolute directory while relative links are configured", async () => {
  const attachment = setup({ prefs: { workMode: "copy" } });
  assert.equal(
    (await harness.module.mirrorAttachment(attachment))?.status,
    "created",
  );
  assert.equal(
    harness.fileContents.get("/dest/paper.pdf")?.toString(),
    "PDF bytes",
  );
  assert.equal(harness.files.has(target), false);
  assert.equal(harness.files.has(original), true);
});

test("an invalid relative destination leaves the original and the absolute destination alone", async () => {
  const attachment = setup();
  for (const [base, enabled, subfolder] of [
    ["", true, "Attanger/Archives"],
    ["/unmounted", true, "Attanger/Archives"],
    ["/cloud", false, "Attanger/Archives"],
    ["/cloud", true, ""],
    ["/cloud", true, "../outside"],
    ["/cloud", true, "Attanger/../outside"],
    ["/cloud", true, "/outside"],
    ["/cloud", true, "D:/outside"],
    ["/cloud", true, "Archives/.. "],
  ]) {
    Zotero.Prefs.set("baseAttachmentPath", base);
    Zotero.Prefs.set("saveRelativeAttachmentPath", enabled);
    Zotero.Prefs.set(`${PREF_PREFIX}.relativeDestDir`, subfolder);
    assert.equal(await harness.module.moveFile(attachment), undefined);
  }
  assert.equal(attachment.calls.erase, 0);
  assert.deepEqual(harness.calls.copy, []);
  assert.equal(harness.files.has(original), true);
  assert.equal(
    harness.calls.localeMessages.at(-1).id,
    "zoteroattanger-relative-destination-unavailable",
  );
});

test("a destination or subfolder template that leads outside the configured directory cannot move files", async () => {
  const attachment = setup({
    directories: [
      "/cloud/Attanger",
      "/cloud/Attanger/Archives",
      "/cloud/Attanger/Archives/away",
      "/outside",
    ],
    symlinks: {
      "/cloud/Attanger/Archives/away": "/outside",
      "/cloud/Attanger/Outside": "/outside",
    },
    formatFilename: () => "away",
  });
  Zotero.Prefs.set(`${PREF_PREFIX}.subfolderFormat`, "{{title}}");
  assert.equal(await harness.module.moveFile(attachment), undefined);
  harness.directories.add("/cloud/Attanger/Outside");
  Zotero.Prefs.set(`${PREF_PREFIX}.relativeDestDir`, "Attanger/Outside");
  assert.equal(await harness.module.moveFile(attachment), undefined);
  assert.deepEqual(harness.calls.copy, []);
  assert.equal(harness.files.has(original), true);
});

test("a vanished Zotero root is not recreated during an attachment move", async () => {
  const attachment = setup();
  const exists = IOUtils.exists;
  IOUtils.exists = async (filePath) => {
    if (filePath === "/cloud/Attanger/Archives") {
      harness.directories.delete("/cloud");
    }
    return exists(filePath);
  };
  assert.equal(await harness.module.moveFile(attachment), undefined);
  assert.equal(harness.files.has(original), true);
  assert.equal(harness.directories.has("/cloud"), false);
  assert.deepEqual(harness.calls.copy, []);
});

test("stored conversion checks the saved relative link before erasing or transferring data", async () => {
  const attachment = setup({
    onCreatedItemSave: async (item) => {
      // Model Zotero accepting the item but storing an absolute path.
      item.currentPath = item.json.path;
    },
  });
  assert.equal(await harness.module.moveFile(attachment), undefined);
  assert.equal(harness.items.get(attachment.id), attachment);
  assert.equal(attachment.calls.erase, 0);
  assert.equal(harness.files.has(original), true);
  assert.equal(harness.files.has(target), false);
  assert.deepEqual(harness.calls.transferIndex, []);
});

test("changing the Zotero root during relinking preserves the original and restores its link", async () => {
  const previousPath = "/old/paper.pdf";
  const attachment = setup({
    fileContents: { [previousPath]: "linked PDF" },
    attachment: {
      mode: "linked",
      path: previousPath,
      onRelink: async (_item, filePath) => {
        if (filePath === target)
          Zotero.Prefs.set("baseAttachmentPath", "/other-cloud");
      },
    },
  });
  assert.equal(await harness.module.moveFile(attachment), undefined);
  assert.equal(await attachment.getFilePathAsync(), previousPath);
  assert.equal(
    harness.fileContents.get(previousPath)?.toString(),
    "linked PDF",
  );
  assert.equal(harness.fileContents.get(target)?.toString(), "linked PDF");
});

test("Windows paths retain the selected subdirectory in portable form", () => {
  setup();
  Zotero.isWin = true;
  const win = path.win32;
  const existing = new Set([
    "c:\\",
    "c:\\cloud",
    "c:\\cloud\\attanger",
    "d:\\",
    "d:\\storage",
  ]);
  Object.assign(PathUtils, {
    filename: win.basename,
    parent: win.dirname,
    joinRelative: win.join,
  });
  Zotero.getStorageDirectory = () => ({ path: "D:\\Storage" });
  Zotero.File.pathToFile = (filePath) => {
    const normalized = win.normalize(filePath);
    return {
      path: normalized,
      exists: () => existing.has(normalized.toLowerCase()),
      isDirectory: () => existing.has(normalized.toLowerCase()),
    };
  };
  const result = esbuild.buildSync({
    entryPoints: ["src/modules/attachmentDestination.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });
  const loaded = { exports: {} };
  new Function("module", "exports", result.outputFiles[0].text)(
    loaded,
    loaded.exports,
  );
  const { getSelectedRelativeDirectory, getRelativeAttachmentDestination } =
    loaded.exports;
  assert.equal(
    getSelectedRelativeDirectory("C:\\Cloud", "c:\\CLOUD\\Attanger\\Archives"),
    "Attanger/Archives",
  );
  assert.equal(
    getSelectedRelativeDirectory("C:\\Cloud", "c:\\Cloud backup\\Attanger"),
    undefined,
  );
  assert.equal(
    getSelectedRelativeDirectory("C:\\Cloud", "c:\\Cloud"),
    undefined,
  );
  Zotero.Prefs.set("baseAttachmentPath", "C:\\Cloud");
  assert.equal(
    getRelativeAttachmentDestination()?.path,
    "C:\\Cloud\\Attanger\\Archives",
  );
  const fileAt = Zotero.File.pathToFile;
  Zotero.File.pathToFile = (filePath) => {
    const file = fileAt(filePath);
    if (file.path.toLowerCase() === "c:\\cloud\\attanger") {
      return { ...file, isSymlink: () => false, target: "D:\\Outside" };
    }
    return file;
  };
  assert.equal(getRelativeAttachmentDestination(), undefined);
});
