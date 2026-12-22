const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const {
  createHarness,
  createRegularItem,
} = require("./helpers/menuHarness.cjs");
const {
  createDocument,
  deferred,
  MockEventTarget,
} = require("./helpers/preferencesHarness.cjs");

const latest = "/source/paper.pdf";
const other = "/archive/source/paper.pdf";
const notes = "/source/notes.txt";
const older = "/archive/source/older.txt";

function setup(t, options = {}) {
  const { prefs, deferStylesheet = false, ...overrides } = options;
  const now = Date.now();
  const modifiedTimes = {
    [latest]: now - 5_000,
    [other]: now - 150_000,
    [notes]: now - 7_220_000,
    [older]: now - 172_820_000,
    "/source/.hidden.txt": now,
  };
  const harness = createHarness({
    directories: ["/source", "/source/sub", "/archive/source"],
    fileContents: {
      [notes]: "notes",
      [other]: "other PDF",
      [older]: "x".repeat(2500),
      [latest]: "newest PDF",
      "/source/.hidden.txt": "hidden",
      "/source/sub/nested.txt": "nested",
    },
    modifiedTimes,
    ...overrides,
    prefs: {
      workMode: "stored",
      deleteSourceAfterImport: true,
      confirmAttachNewFile: true,
      extraSourceDirs: '["/archive/source"]',
      ...prefs,
    },
  });
  const opened = deferred();
  const stylesheetAdded = deferred();
  let openCount = 0;
  const makeWindow = (properties) => {
    const owner = Object.assign(new MockEventTarget(), {
      innerWidth: 900,
      innerHeight: 700,
      requestAnimationFrame: (callback) =>
        harness.clock.setTimeout(callback, 16),
      cancelAnimationFrame: (id) => harness.clock.clearTimeout(id),
      ...properties,
    });
    const doc = (owner.document = createDocument());
    doc.defaultView = owner;
    const create = doc.createElementNS;
    doc.createElementNS = (namespace, tag) => {
      const element = create(namespace, tag);
      if (tag !== "dialog") return element;
      element.style.setProperty = (key, value) => {
        element.style[key] = value;
      };
      element.getBoundingClientRect = () => ({ width: 490, height: 320 });
      element.show = () => {
        assert.ok(element.parentElement);
        element.open = true;
        const content = element.querySelector("#attanger-download-content");
        content.clientHeight = content.scrollHeight = 200;
        const accept = element.querySelector("#attanger-download-accept");
        accept.click = () => {
          if (!accept.disabled)
            void element.querySelector("form").emit("submit");
        };
        element.querySelector("input").focus();
        openCount++;
        opened.resolve({ dialog: element, owner });
      };
      element.close = () => {
        element.open = false;
        void element.emit("close");
      };
      return element;
    };
    const append = doc.documentElement.append.bind(doc.documentElement);
    doc.documentElement.append = (...children) => {
      append(...children);
      for (const child of children) {
        if (child.tagName === "link") {
          assert.match(child.href, /recentDownloadPicker\.css$/);
          stylesheetAdded.resolve(child);
          if (!deferStylesheet) queueMicrotask(() => void child.emit("load"));
        }
      }
    };
    return owner;
  };
  const main = makeWindow({ ...window, ZoteroPane });
  global.window = main;
  Zotero.locale = "en-US";
  const parent = createRegularItem(harness, { title: "Captured title" });
  harness.selectedItems = [parent];

  const menu = new harness.module.default();
  t.after(() => {
    menu.dispose();
    harness.cleanup();
  });
  const registration = (type) =>
    harness.menuRegistrations.find((m) => m.type === type).config;
  const attach = registration("item").children.find(
    ({ id }) => id === "attanger-attach-new-file",
  ).commandListener;
  const collectionAttach = registration("collection").commandListener;
  return {
    harness,
    menu,
    parent,
    main,
    modifiedTimes,
    opened: opened.promise,
    stylesheetAdded: stylesheetAdded.promise,
    attach,
    collectionAttach,
    makeWindow,
    opens: () => openCount,
  };
}

test("unloading before styles are ready cannot open the picker later", async (t) => {
  const { main, attach, stylesheetAdded, opens, harness } = setup(t, {
    deferStylesheet: true,
  });
  const run = attach();
  const stylesheet = await stylesheetAdded;
  assert.equal(opens(), 0);
  await main.emit("unload");
  await stylesheet.emit("load");
  await run;
  assert.equal(opens(), 0);
  assert.equal(stylesheet.parentElement, null);
  assert.equal(harness.calls.importFromFile.length, 0);
});

function picker({ owner }) {
  const node = (name) =>
    owner.document.getElementById(`attanger-download-${name}`);
  const rows = () => node("list").children;
  const check = async (index, checked = true) => {
    const checkbox = rows()[index].children[0];
    checkbox.checked = checked;
    await checkbox.emit("change");
  };
  return { node, rows, check, submit: () => node("form").emit("submit") };
}

test("the picker follows the original visible item row and flips above it near the bottom", async (t) => {
  const { main, attach, opened, parent, harness } = setup(t);
  const doc = main.document;
  const body = doc.createElementNS("", "div");
  body.setAttribute("class", "virtualized-table-body");
  body.getBoundingClientRect = () => ({
    left: 200,
    right: 850,
    top: 80,
    bottom: 650,
  });
  const row = doc.createElementNS("", "div");
  let top = 150;
  row.getBoundingClientRect = () => ({
    left: 200,
    right: 850,
    top,
    bottom: top + 24,
  });
  body.append(row);
  doc.documentElement.append(body);
  row.focus();
  const ids = [];
  ZoteroPane.itemsView = {
    getRowIndexByID(id) {
      ids.push(id);
      return id === parent.id ? 0 : false;
    },
    tree: { getRowElement: (index) => (index === 0 ? row : null) },
  };

  const run = attach();
  const entry = await opened;
  const { dialog } = entry;
  assert.equal(dialog.getAttribute("data-anchor-side"), "below");
  assert.equal(dialog.style["--attanger-picker-top"], "184px");
  assert.equal(dialog.style["--attanger-picker-arrow"], "245px");
  harness.selectedItems = [createRegularItem(harness, { id: 12 })];
  top = 600;
  await main.emit("scroll", { composedPath: () => [body] });
  await harness.clock.runAll();
  assert.equal(dialog.getAttribute("data-anchor-side"), "above");
  assert.equal(dialog.style["--attanger-picker-top"], "270px");

  top = 660;
  await main.emit("scroll", { composedPath: () => [body] });
  await harness.clock.runAll();
  assert.equal(dialog.getAttribute("data-anchor-side"), null);
  assert.deepEqual(ids, [parent.id, parent.id, parent.id]);
  await main.emit("keydown", { key: "Escape" });
  await run;
  assert.equal(doc.activeElement, row);
});

test("the optional picker starts with three files across folders and imports only the checked entries", async (t) => {
  const { harness, opened, attach, parent } = setup(t);
  const run = attach();
  const { node, rows, check, submit } = picker(await opened);
  const names = () =>
    rows().map((row) => row.children[1].children[0].textContent);
  const checked = () => rows().map((row) => row.children[0].checked);
  assert.deepEqual(names(), ["paper.pdf", "paper.pdf", "notes.txt"]);
  assert.deepEqual(checked(), [true, false, false]);
  assert.equal(
    node("icon").src,
    "chrome://zoteroattanger/content/icons/attachNewFile.png",
  );
  assert.equal(
    rows()[0].children[1].children[1].children[0].textContent,
    "/source",
  );
  assert.equal(
    rows()[1].children[1].children[1].children[0].textContent,
    "/archive/source",
  );
  assert.match(rows()[0].children[2].children[0].textContent, /seconds ago$/);
  assert.ok(rows()[0].children[2].children[0].title);
  assert.equal(rows()[1].children[2].children[0].textContent, "2 minutes ago");
  assert.equal(rows()[2].children[2].children[0].textContent, "2 hours ago");
  assert.equal(rows()[0].children[2].children[1].textContent, "10 byte");
  await check(0, false);
  assert.equal(node("accept").disabled, true);
  await submit();
  assert.deepEqual(harness.calls.importFromFile, []);
  await check(1);
  await node("more").emit("click");
  assert.deepEqual(names(), [
    "paper.pdf",
    "paper.pdf",
    "notes.txt",
    "older.txt",
  ]);
  assert.deepEqual(checked(), [false, true, false, false]);
  assert.equal(rows()[3].children[2].children[1].textContent, "2.5 kB");
  assert.equal(rows()[3].children[2].children[0].textContent, "2 days ago");
  assert.equal(node("more").hidden, true);
  await check(3);
  harness.selectedItems = [createRegularItem(harness, { id: 12 })];
  await submit();
  await run;
  assert.deepEqual(
    harness.calls.importFromFile.map(({ file, parentItemID }) => [
      file,
      parentItemID,
    ]),
    [
      [other, parent.id],
      [older, parent.id],
    ],
  );
  assert.equal(harness.files.has(other), false);
  assert.equal(harness.files.has(older), false);
  assert.equal(harness.files.has(latest), true);
});

test("hiding notifications keeps the optional picker and still imports its selection", async (t) => {
  const { attach, harness, opened, parent } = setup(t, {
    prefs: { hideNotifications: true },
  });
  const run = attach();
  await picker(await opened).submit();
  await run;

  assert.equal(parent.attachmentIDs.length, 1);
  assert.deepEqual(
    harness.calls.importFromFile.map(({ file }) => file),
    [latest],
  );
  assert.equal(harness.calls.progressWindows.length, 0);
});

test("preference off still attaches the latest file without opening the picker", async (t) => {
  const { attach, harness, opens } = setup(t, {
    prefs: { confirmAttachNewFile: false },
  });
  await attach();
  assert.equal(opens(), 0);
  assert.deepEqual(
    harness.calls.importFromFile.map(({ file }) => file),
    [latest],
  );
});

test("Enter in the file list attaches the current selection and requires a checked file", async (t) => {
  const { main, attach, opened, harness } = setup(t);
  const run = attach();
  const { node, check } = picker(await opened);
  await check(0, false);
  await main.emit("keydown", { key: "Enter" });
  assert.deepEqual(harness.calls.importFromFile, []);

  await check(1);
  await main.emit("keydown", { key: "Enter", isComposing: true });
  assert.ok(node("form"));
  node("cancel").focus();
  await main.emit("keydown", { key: "Enter" });
  assert.ok(node("form"));
  node("list").querySelector("input").focus();
  await main.emit("keydown", { key: "Enter" });
  await run;
  assert.deepEqual(
    harness.calls.importFromFile.map(({ file }) => file),
    [other],
  );
});

test("the shortcut opens the picker for the triggering window's selected item", async (t) => {
  const { harness, opened, makeWindow } = setup(t, {
    prefs: { "attachNewFile.shortcut": "Ctrl + I" },
  });
  const item = createRegularItem(harness, { id: 12 });
  const owner = makeWindow({
    ZoteroPane: { ...ZoteroPane, getSelectedItems: () => [item] },
  });
  const run = Promise.all(
    harness.keyboardRegistrations.map((callback) =>
      callback(
        { target: { ownerDocument: { defaultView: owner } } },
        { keyboard: { equals: (key) => key === "control,i" }, type: "keyup" },
      ),
    ),
  );
  const entry = await opened;
  assert.equal(entry.owner, owner);
  await picker(entry).submit();
  await run;
  assert.equal(harness.calls.importFromFile[0].parentItemID, item.id);
});

for (const action of [
  "cancel",
  "Escape",
  "outside click",
  "dialog close",
  "owner unload",
  "plugin disposal",
]) {
  test(`picker ${action} leaves sources untouched and releases the owner listener`, async (t) => {
    const { attach, harness, menu, opened, opens, main } = setup(t);
    const run = attach();
    const entry = await opened;
    const { dialog } = entry;
    const { node } = picker(entry);
    await attach();
    assert.equal(opens(), 1);
    assert.equal(main.listenerCount("unload"), 1);
    if (action === "cancel") await node("cancel").emit("click");
    if (action === "Escape") await main.emit("keydown", { key: "Escape" });
    if (action === "outside click")
      await main.emit("pointerdown", { composedPath: () => [main] });
    if (action === "dialog close") dialog.close();
    if (action === "owner unload") await main.emit("unload");
    if (action === "plugin disposal") menu.dispose();
    await run;
    assert.equal(dialog.open, false);
    assert.equal(dialog.parentElement, null);
    assert.equal(
      Boolean(main.document.getElementById("attanger-download-picker-style")),
      false,
    );
    assert.equal(dialog.listenerCount("close"), 0);
    assert.equal(dialog.listenerCount("cancel"), 0);
    assert.equal(main.listenerCount("unload"), 0);
    assert.equal(main.listenerCount("pointerdown"), 0);
    assert.equal(main.listenerCount("scroll"), 0);
    assert.deepEqual(harness.calls.importFromFile, []);
    assert.deepEqual(harness.calls.remove, []);
  });
}

test("a changed file, failed import and duplicate PDF yield one warning and do not stop other checked files", async (t) => {
  const { attach, harness, opened, modifiedTimes, parent } = setup(t, {
    prefs: { hideNotifications: true },
  });
  harness.writeFile(other, "newest PDF");
  const changed = "/source/changed.txt";
  harness.writeFile(changed, "old contents");
  const importFromFile = Zotero.Attachments.importFromFile;
  Zotero.Attachments.importFromFile = async (input) => {
    if (input.file === notes) throw new Error("Test import failure");
    return importFromFile(input);
  };
  const run = attach();
  const { node, check, submit } = picker(await opened);
  await check(1);
  await check(2);
  await node("more").emit("click");
  await check(3);
  await check(4);
  modifiedTimes[changed] = 2;
  await submit();
  await run;
  assert.equal(parent.attachmentIDs.length, 2);
  assert.deepEqual(
    harness.calls.importFromFile.map(({ file }) => file),
    [latest, older],
  );
  assert.deepEqual(
    [other, notes, changed].map((file) => harness.files.has(file)),
    [true, true, true],
  );
  assert.deepEqual(
    harness.calls.localeMessages.find(({ id }) =>
      id.endsWith("attach-picker-result"),
    ).args,
    { attached: 2, skipped: 3 },
  );
  assert.equal(harness.calls.progressWindows.length, 1);
  assert.equal(
    harness.calls.progressWindows[0].lines[0].text,
    "zoteroattanger-attach-picker-result",
  );
});

test("a batch with only a duplicate and a success stays quiet when routine notifications are hidden", async (t) => {
  const { attach, harness, opened, parent } = setup(t, {
    prefs: { hideNotifications: true },
  });
  harness.writeFile(other, "newest PDF");
  const run = attach();
  const { check, submit } = picker(await opened);
  await check(1);
  await submit();
  await run;
  assert.equal(parent.attachmentIDs.length, 1);
  assert.equal(harness.files.has(other), true);
  assert.equal(harness.calls.progressWindows.length, 0);
});

test("a changed download warns even when routine notifications are hidden", async (t) => {
  const { attach, harness, opened, modifiedTimes } = setup(t, {
    prefs: { hideNotifications: true },
  });
  const run = attach();
  const { submit } = picker(await opened);
  modifiedTimes[latest]++;
  await submit();
  await run;
  assert.deepEqual(harness.calls.importFromFile, []);
  assert.equal(harness.calls.progressWindows.length, 1);
  assert.equal(
    harness.calls.progressWindows[0].lines[0].text,
    "zoteroattanger-attach-picker-file-changed",
  );
});

test("a replacement after importing a checked non-PDF remains in the download folder", async (t) => {
  const { attach, harness, opened, modifiedTimes } = setup(t);
  const importFromFile = Zotero.Attachments.importFromFile;
  Zotero.Attachments.importFromFile = async (input) => {
    const item = await importFromFile(input);
    harness.writeFile(notes, "replacement");
    modifiedTimes[notes]++;
    return item;
  };
  const run = attach();
  const { check, submit } = picker(await opened);
  await check(0, false);
  await check(2);
  await submit();
  await run;
  assert.equal(harness.fileContents.get(notes).toString(), "replacement");
  assert.deepEqual(harness.calls.remove, []);
});

test("collection picker uses the window that triggered the command and recognizes all imported standalone files", async (t) => {
  const { collectionAttach, opened, harness, makeWindow } = setup(t, {
    prefs: { extraSourceDirs: "[]" },
  });
  const collection = { id: 42, libraryID: 1, name: "Target collection" };
  harness.items.set(collection.id, collection);
  const owner = makeWindow({
    ZoteroPane: { ...ZoteroPane, getSelectedCollection: () => collection },
  });
  const run = collectionAttach({
    target: { ownerDocument: { defaultView: owner } },
  });
  const entry = await opened;
  assert.equal(entry.owner, owner);
  const { check, submit, rows } = picker(entry);
  assert.equal(
    rows()[0].children[1].children[1].children[0].textContent,
    "/source",
  );
  await check(1);
  await submit();
  await run;
  assert.deepEqual(
    harness.calls.importFromFile.map(({ file, collections }) => [
      file,
      collections,
    ]),
    [
      [latest, [42]],
      [notes, [42]],
    ],
  );
  assert.equal(harness.calls.recognize.length, 1);
  assert.equal(harness.calls.recognize[0].length, 2);
});

test("the default setting and dialog texts ship in every supported locale", () => {
  assert.match(
    fs.readFileSync("addon/prefs.js", "utf8"),
    /\.confirmAttachNewFile", false/,
  );
  const prefs = fs.readFileSync(
    "addon/chrome/content/preferences.xhtml",
    "utf8",
  );
  assert.match(
    prefs,
    /id="confirm-attach-new-file"[^>]*preference="[^"\n]+\.confirmAttachNewFile"/,
  );
  for (const locale of fs.readdirSync("addon/locale")) {
    assert.match(
      fs.readFileSync(`addon/locale/${locale}/preferences.ftl`, "utf8"),
      /^confirm-attach-new-file =\s*\.label = .+/m,
    );
    const addon = fs.readFileSync(`addon/locale/${locale}/addon.ftl`, "utf8");
    for (const key of [
      "target",
      "recent",
      "order",
      "more",
      "cancel",
      "accept",
      "selected",
      "empty",
      "error",
      "file-error",
      "file-changed",
      "result",
    ]) {
      assert.match(addon, new RegExp(`^attach-picker-${key} = .+`, "m"));
    }
  }
});
