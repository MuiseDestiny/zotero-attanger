const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, test } = require("node:test");
const esbuild = require("esbuild");

const XUL = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";

function loadModule() {
  const output = esbuild.buildSync({
    entryPoints: [path.join(process.cwd(), "src/utils/toolkitMenu.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
  }).outputFiles[0].text;
  const module = { exports: {} };
  new Function("module", "exports", "require", output)(
    module,
    module.exports,
    require,
  );
  return module.exports;
}

class FakeElement {
  constructor(doc, localName, namespaceURI = XUL) {
    this.ownerDocument = doc;
    this.localName = localName;
    this.namespaceURI = namespaceURI;
    this.nodeType = 1;
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    const classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => classes.add(name)),
      contains: (name) => classes.has(name),
    };
  }
  get id() {
    return this.getAttribute("id") || "";
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  addEventListener(type, listener) {
    const list = this.listeners.get(type) || [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  removeEventListener(type, listener) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(
      type,
      list.filter((entry) => entry !== listener),
    );
  }
  emit(type) {
    for (const listener of this.listeners.get(type) || []) listener({ type });
  }
  *walk() {
    yield this;
    for (const child of this.children) yield* child.walk();
  }
}

function createDocument() {
  const doc = {};
  doc.documentElement = new FakeElement(doc, "window");
  doc.createElementNS = (namespace, name) =>
    new FakeElement(doc, name, namespace);
  doc.getElementById = (id) => {
    for (const node of doc.documentElement.walk())
      if (node.id === id) return node;
    return null;
  };
  return doc;
}

function setup(zotero) {
  global.Zotero = zotero;
  const doc = createDocument();
  const popup = new FakeElement(doc, "menupopup");
  popup.setAttribute("id", "zotero-itemmenu");
  doc.documentElement.appendChild(popup);
  const { LegacyMenu } = loadModule();
  const toolkit = { Menu: new LegacyMenu() };
  toolkit.Menu.attach(doc);
  return { doc, popup, toolkit };
}

afterEach(() => {
  delete global.Zotero;
});

test("registered menus drop false-valued attributes so Zotero 11 keeps them visible and enabled", () => {
  const { doc, popup, toolkit } = setup({ isMac: false, version: "11.0" });
  toolkit.Menu.register("item", {
    tag: "menu",
    id: "attanger-menu",
    label: "Attanger",
    children: [
      { tag: "menuitem", label: "Attach" },
      { tag: "menuitem", label: "Disabled", disabled: true },
      { tag: "menuseparator" },
    ],
  });
  const menu = doc.getElementById("attanger-menu");
  const items = [...menu.walk()].filter((node) =>
    ["menu", "menuitem", "menuseparator"].includes(node.localName),
  );
  assert.equal(items.length, 4);
  for (const node of items) {
    assert.ok(node.id, "every node gets an id");
    for (const attribute of ["hidden", "checked"])
      assert.equal(node.hasAttribute(attribute), false);
    assert.notEqual(node.getAttribute("type"), "");
  }
  assert.equal(items[1].hasAttribute("disabled"), false);
  assert.equal(items[2].getAttribute("disabled"), "true");
  assert.equal(popup.children.length, 1);
});

test("false values written again on popupshowing are removed", () => {
  const { doc, popup, toolkit } = setup({ isMac: false, version: "11.0" });
  toolkit.Menu.register("item", {
    tag: "menuitem",
    id: "late",
    onShowing: (node) => node.setAttribute("hidden", "false"),
  });
  popup.emit("popupshowing");
  assert.equal(doc.getElementById("late").hasAttribute("hidden"), false);
});

test("Zotero 11 on macOS scopes menu icons by id; Zotero 7-10 add no stylesheet", () => {
  for (const [zotero, expected] of [
    [{ isMac: true, version: "11.0.0" }, true],
    [{ isMac: true, version: "7.0.15" }, false],
    [{ isMac: false, version: "11.0.0" }, false],
  ]) {
    const { doc, toolkit } = setup(zotero);
    toolkit.Menu.register("item", {
      tag: "menu",
      id: "iconic",
      icon: "chrome://zoteroattanger/content/icons/favicon.png",
      children: [{ tag: "menuitem", label: "Plain" }],
    });
    const styles = doc.documentElement.children.filter(
      (node) => node.localName === "style",
    );
    assert.equal(styles.length, expected ? 1 : 0, zotero.version);
    if (expected) {
      assert.match(styles[0].textContent, /#iconic\{list-style-image:url\(/);
      assert.match(styles[0].textContent, /--menuitem-icon/);
      assert.ok(doc.getElementById("iconic").classList.contains("menu-iconic"));
      toolkit.Menu.unregisterAll();
      assert.equal(
        doc.documentElement.children.some((node) => node.localName === "style"),
        false,
      );
    }
  }
});

test("Zotero 10 menus update per window and remove commands and popup listeners", () => {
  const { doc, popup, toolkit } = setup({ version: "10.0.10" });
  const second = createDocument();
  const otherPopup = new FakeElement(second, "menupopup");
  otherPopup.setAttribute("id", "zotero-itemmenu");
  second.documentElement.appendChild(otherPopup);
  let visible = false;
  let commands = 0;
  const options = {
    tag: "menu",
    id: "attanger-menu",
    children: [
      {
        tag: "menuitem",
        id: "run",
        label: "Run",
        getVisibility: () => visible,
        commandListener: () => commands++,
      },
    ],
  };
  toolkit.Menu.register("item", options);
  toolkit.Menu.attach(second);
  toolkit.Menu.attach(second);
  assert.equal(otherPopup.children.length, 1);
  popup.emit("popupshowing");
  const first = doc.getElementById("run");
  assert.equal(first.getAttribute("hidden"), "true");
  visible = true;
  popup.emit("popupshowing");
  assert.equal(first.hasAttribute("hidden"), false);
  first.emit("command");
  toolkit.Menu.detach(doc);
  first.emit("command");
  assert.equal(commands, 1);
  assert.equal(popup.children.length, 0);
  assert.equal(popup.listeners.get("popupshowing").length, 0);
  toolkit.Menu.register("item", options);
  assert.equal(otherPopup.listeners.get("popupshowing").length, 1);
  assert.equal(otherPopup.children.length, 1);
  second.getElementById("run").emit("command");
  assert.equal(commands, 2);
  toolkit.Menu.unregisterAll();
  assert.equal(otherPopup.children.length, 0);
  assert.equal(otherPopup.listeners.get("popupshowing").length, 0);
});

test("the production bundle starts without toolkit protocol handlers and keeps one set of menus and shortcuts", async () => {
  const { esbuildOptions } = await import("../scripts/build.mjs");
  const script = esbuild.buildSync({
    ...esbuildOptions,
    define: { __env__: '"production"' },
    write: false,
  }).outputFiles[0].text;
  assert.doesNotMatch(
    script,
    /zotero:\/\/(plugin|ztoolkit-debug)|getProtocolHandler\("zotero"\)/,
  );
  const doc = createDocument();
  for (const target of ["item", "collection"]) {
    const popup = new FakeElement(doc, "menupopup");
    popup.setAttribute("id", `zotero-${target}menu`);
    doc.documentElement.appendChild(popup);
  }
  const win = Object.assign(new FakeElement(doc, "window"), {
    document: doc,
    AbortController,
  });
  const readerOwners = [];
  const observers = new Set();
  const Zotero = {
    version: "10.0.10",
    debug() {},
    logError(error) {
      throw error;
    },
    Item: class {
      id = 2;
      parentItemID = 1;
      attachmentContentType = "application/pdf";
      attachmentFilename = "Paper.pdf";
      title = "Paper.pdf";
      getField(key) {
        return this[key];
      }
      setField(key, value) {
        this[key] = value;
      }
      async renameAttachmentFile(name) {
        this.attachmentFilename = name;
        return true;
      }
      setAutoAttachmentTitle() {
        this.title = "PDF";
      }
    },
    getMainWindows: () => [win],
    getMainWindow: () => win,
    Utilities: { randomString: () => "test" },
    Reader: {
      _readers: [],
      registerEventListener: (_event, _callback, owner) =>
        readerOwners.push(owner),
    },
    Plugins: {
      addObserver: (observer) => observers.add(observer),
      removeObserver: (observer) => observers.delete(observer),
    },
    Prefs: { get: (key) => (key.endsWith(".workMode") ? "stored" : undefined) },
    PreferencePanes: { register() {} },
    Notifier: { registerObserver: () => "observer", unregisterObserver() {} },
  };
  const context = {
    Zotero,
    rootURI: "file:///test-addon/",
    Localization: class {
      formatMessagesSync() {
        return [];
      }
    },
    globalThis: {
      Zotero,
      Components: { utils: { getGlobalForObject: () => ({ Function }) } },
      Services: { wm: { addListener() {}, removeListener() {} } },
    },
  };
  context._globalThis = context;
  require("node:vm").runInNewContext(script, context);
  const { config } = require("../package.json");
  const hooks = Zotero[config.addonInstance].hooks;
  await hooks.onStartup();
  await hooks.onMainWindowLoad(win);
  assert.deepEqual(readerOwners, [config.addonID]);
  assert.equal(win.listeners.get("keydown").length, 1);
  assert.equal(doc.getElementById("zotero-itemmenu").children.length, 2);
  assert.equal(doc.getElementById("zotero-collectionmenu").children.length, 1);
  assert.equal(observers.size, 1);
  const item = new Zotero.Item();
  const options = { unique: true, updateTitle: false };
  await item.renameAttachmentFile("New.pdf", options);
  item.setAutoAttachmentTitle();
  assert.equal(item.title, "New.pdf");
  hooks.onShutdown();
  await item.renameAttachmentFile("After.pdf", options);
  item.setAutoAttachmentTitle();
  assert.equal(item.title, "PDF");
  assert.equal(observers.size, 0);
  assert.equal(win.listeners.get("keydown").length, 0);
  assert.equal(doc.getElementById("zotero-itemmenu").children.length, 0);
  assert.equal(doc.getElementById("zotero-collectionmenu").children.length, 0);
});
