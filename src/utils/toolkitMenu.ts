import {
  menuShowingHook,
  type ContextMenuTarget,
  type MenuitemOptions,
} from "./contextMenu";
import { config } from "../../package.json";

const XUL_NAMESPACE =
  "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const MENU_TAGS = new Set(["menu", "menuitem", "menuseparator"]);

// Gecko checks the presence of boolean attributes, even after showing hooks.
export function normalizeMenuAttributes(node: unknown): void {
  const element = node as Element | null;
  if (
    !element ||
    typeof element !== "object" ||
    element.nodeType !== 1 ||
    element.namespaceURI !== XUL_NAMESPACE ||
    !MENU_TAGS.has(element.localName)
  )
    return;
  for (const attribute of ["disabled", "checked", "hidden"]) {
    if (element.getAttribute(attribute) === "false")
      element.removeAttribute(attribute);
  }
  if (element.getAttribute("type") === "") element.removeAttribute("type");
}

/**
 * Zotero 11 on macOS hides .menu-iconic/.menuitem-iconic icons in the item and
 * collection menus with `list-style-image: none !important`. Zotero's own
 * MenuManager scopes the icon to the element; mirror that by id. Zotero 7-10
 * keep the original inline list-style-image.
 */
export function needsMacMenuIconFix(
  zotero = (globalThis as { Zotero?: typeof Zotero }).Zotero,
) {
  if (!zotero?.isMac) return false;
  const major = parseInt(String(zotero.version).split(".")[0], 10);
  return Number.isFinite(major) && major >= 11;
}

function applyMacMenuIconFix(
  doc: Document,
  entries: Array<{ element: Element; options: MenuitemOptions }>,
) {
  const rules: string[] = [];
  for (const { element, options } of entries) {
    if (!options.icon || !element.id) continue;
    // Zotero 11 expects these classes on macOS too.
    element.classList.add(
      options.tag === "menu" ? "menu-iconic" : "menuitem-iconic",
    );
    const url = `url(${JSON.stringify(options.icon)})`;
    rules.push(
      `#${element.id}{list-style-image:${url} !important;--menuitem-icon:${url}}`,
      `#${element.id}>.menu-icon{display:revert !important}`,
    );
  }
  if (!rules.length) return undefined;
  const style = doc.createElementNS(
    "http://www.w3.org/1999/xhtml",
    "style",
  ) as HTMLStyleElement;
  style.textContent = rules.join("\n");
  doc.documentElement.appendChild(style);
  return style;
}

type Registration = { target: ContextMenuTarget; options: MenuitemOptions };
type Cleanup = () => void;
let generatedID = 0;

function mount(doc: Document, { target, options }: Registration) {
  const popup = doc.getElementById(`zotero-${target}menu`);
  if (!popup) return;
  const entries: Array<{
    element: Element;
    options: MenuitemOptions;
    onShowing: ReturnType<typeof menuShowingHook>;
  }> = [];
  const create = (option: MenuitemOptions) => {
    const element = doc.createElementNS(XUL_NAMESPACE, option.tag);
    element.setAttribute(
      "id",
      option.id || `${config.addonRef}-menu-${++generatedID}`,
    );
    if (option.label) element.setAttribute("label", option.label);
    if (option.hidden) element.setAttribute("hidden", "true");
    if (option.disabled) element.setAttribute("disabled", "true");
    if (option.icon) {
      if (!Zotero.isMac)
        element.classList.add(
          option.tag === "menu" ? "menu-iconic" : "menuitem-iconic",
        );
      element.setAttribute(
        "style",
        `list-style-image:url(${JSON.stringify(option.icon)})`,
      );
    }
    if (option.commandListener)
      element.addEventListener("command", option.commandListener);
    // The legacy macOS icon fix uses a scoped stylesheet.
    const onShowing = menuShowingHook(option, false, (error) =>
      ztoolkit.log(error),
    );
    entries.push({ element, options: option, onShowing });
    if (option.tag === "menu") {
      const sub = doc.createElementNS(XUL_NAMESPACE, "menupopup");
      option.children?.forEach((child) => sub.appendChild(create(child)));
      element.appendChild(sub);
    }
    return element;
  };
  const root = create(options);
  const show = (event: Event) => {
    for (const { element, onShowing } of entries) {
      const toggle = (name: string, on: boolean) =>
        on ? element.setAttribute(name, "true") : element.removeAttribute(name);
      onShowing(event, {
        menuElem: element,
        setVisible: (visible) => toggle("hidden", !visible),
        setEnabled: (enabled) => toggle("disabled", !enabled),
      });
      normalizeMenuAttributes(element);
    }
  };
  popup.appendChild(root);
  const style = needsMacMenuIconFix()
    ? applyMacMenuIconFix(doc, entries)
    : undefined;
  popup.addEventListener("popupshowing", show);
  return () => {
    popup.removeEventListener("popupshowing", show);
    for (const { element, options } of entries) {
      if (options.commandListener)
        element.removeEventListener("command", options.commandListener);
    }
    style?.remove();
    root.remove();
  };
}

/** Toolkit 6 no longer supplies menus for hosts without Zotero.MenuManager. */
export class LegacyMenu {
  private registrations = new Map<string, Registration>();
  private documents = new Map<Document, Map<string, Cleanup>>();

  attach(doc: Document) {
    if (this.documents.has(doc)) return;
    const cleanups = new Map<string, Cleanup>();
    this.documents.set(doc, cleanups);
    for (const [id, registration] of this.registrations) {
      const cleanup = mount(doc, registration);
      if (cleanup) cleanups.set(id, cleanup);
    }
  }

  detach(doc: Document) {
    this.documents.get(doc)?.forEach((cleanup) => cleanup());
    this.documents.delete(doc);
  }

  register(target: ContextMenuTarget, options: MenuitemOptions): false | void {
    const id = options.id;
    if (!id) return false;
    this.unregister(id);
    const registration = { target, options };
    this.registrations.set(id, registration);
    for (const [doc, cleanups] of this.documents) {
      const cleanup = mount(doc, registration);
      if (cleanup) cleanups.set(id, cleanup);
    }
  }

  unregister(id: string) {
    this.registrations.delete(id);
    for (const cleanups of this.documents.values()) {
      cleanups.get(id)?.();
      cleanups.delete(id);
    }
  }

  unregisterAll() {
    for (const doc of this.documents.keys()) this.detach(doc);
    this.registrations.clear();
  }
}
