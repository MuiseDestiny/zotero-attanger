import { config } from "../../package.json";
import { getString } from "../utils/locale";
import type { getDownloadAnchor } from "./recentDownloadAnchor";
import type { RecentDownload } from "./recentDownloads";

const FIRST_PAGE = 3;
const MORE_PAGE = 30;
const HTML = "http://www.w3.org/1999/xhtml";
const CONTENT = `chrome://${config.addonRef}/content`;
const VIEWPORT_MARGIN = 12;
const ANCHOR_GAP = 10;
const MAX_HEIGHT = 380;

export function pickRecentDownloads(
  owner: Window,
  files: RecentDownload[],
  target: string,
  signal: AbortSignal,
  getAnchor: () => ReturnType<typeof getDownloadAnchor>,
) {
  return new Promise<RecentDownload[]>((resolve, reject) => {
    if (signal.aborted || owner.closed) {
      resolve([]);
      return;
    }

    const doc = owner.document;
    const previousFocus = doc.activeElement as HTMLElement | null;
    const dialog = doc.createElementNS(HTML, "dialog") as HTMLDialogElement;
    dialog.style.setProperty("--attanger-picker-max-height", `${MAX_HEIGHT}px`);
    const stylesheet = doc.createElementNS(HTML, "link") as HTMLLinkElement;
    stylesheet.id = "attanger-download-picker-style";
    stylesheet.rel = "stylesheet";
    stylesheet.href = `${CONTENT}/recentDownloadPicker.css`;

    let frame: number | undefined;
    const cleanup = () => {
      if (frame !== undefined) owner.cancelAnimationFrame(frame);
      owner.removeEventListener("resize", schedulePosition);
      owner.removeEventListener("scroll", onScroll, true);
      owner.removeEventListener("pointerdown", onOutsidePointer, true);
      owner.removeEventListener("keydown", onKeyDown, true);
      signal.removeEventListener("abort", cancel);
      owner.removeEventListener("unload", cancel);
      dialog.removeEventListener("cancel", cancel);
      dialog.removeEventListener("close", cancel);
      stylesheet.removeEventListener("load", show);
      stylesheet.removeEventListener("error", styleError);
      if (dialog.open) dialog.close();
      dialog.remove();
      stylesheet.remove();
    };
    const fail = (error: unknown) => {
      cleanup();
      reject(error);
    };
    const finish = (selection: RecentDownload[], restoreFocus = false) => {
      // Outside clicks keep their normal Zotero focus and selection behavior.
      const shouldRestore = restoreFocus && dialog.contains(doc.activeElement);
      cleanup();
      if (shouldRestore && previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
      resolve(selection);
    };
    const cancel = (event: Event) => {
      if (event.type === "cancel") event.preventDefault();
      finish([], event.type === "cancel");
    };
    const onOutsidePointer = (event: Event) => {
      if (!event.composedPath().includes(dialog)) finish([]);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const focused = doc.activeElement;
      if (
        !dialog.contains(focused) ||
        event.isComposing ||
        event.defaultPrevented
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish([], true);
        return;
      }
      // The footer buttons keep their native keyboard actions when focused.
      if (event.key !== "Enter" || focused?.localName === "button") return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat)
        dialog
          .querySelector<HTMLButtonElement>("#attanger-download-accept")
          ?.click();
    };
    const schedulePosition = () => {
      if (!dialog.open || frame !== undefined) return;
      frame = owner.requestAnimationFrame(() => {
        frame = undefined;
        placePicker(dialog, owner, getAnchor());
      });
    };
    const onScroll = (event: Event) => {
      if (!event.composedPath().includes(dialog)) schedulePosition();
    };
    const show = () => {
      try {
        dialog.show();
        placePicker(dialog, owner, getAnchor());
        owner.addEventListener("resize", schedulePosition);
        owner.addEventListener("scroll", onScroll, true);
        owner.addEventListener("pointerdown", onOutsidePointer, true);
        owner.addEventListener("keydown", onKeyDown, true);
      } catch (error) {
        fail(error);
      }
    };
    const styleError = () =>
      fail(new Error("Could not load download picker CSS"));

    try {
      initializePicker(
        dialog,
        files,
        target,
        (selection) => finish(selection, true),
        schedulePosition,
      );
      dialog.addEventListener("cancel", cancel);
      dialog.addEventListener("close", cancel);
      owner.addEventListener("unload", cancel, { once: true });
      signal.addEventListener("abort", cancel, { once: true });
      stylesheet.addEventListener("load", show, { once: true });
      stylesheet.addEventListener("error", styleError, { once: true });
      doc.documentElement.append(stylesheet, dialog);
    } catch (error) {
      fail(error);
    }
  });
}

function placePicker(
  dialog: HTMLDialogElement,
  owner: Window,
  anchor: ReturnType<typeof getDownloadAnchor>,
) {
  const content = dialog.querySelector<HTMLElement>(
    "#attanger-download-content",
  )!;
  const { width, height } = dialog.getBoundingClientRect();
  const available = owner.innerHeight - VIEWPORT_MARGIN * 2;
  const chrome = height - content.clientHeight;
  const natural = chrome + content.scrollHeight;
  const desired = Math.min(natural, MAX_HEIGHT);
  const below = anchor
    ? owner.innerHeight - VIEWPORT_MARGIN - anchor.bottom - ANCHOR_GAP
    : 0;
  const above = anchor ? anchor.top - VIEWPORT_MARGIN - ANCHOR_GAP : 0;
  const side = below >= desired || below >= above ? "below" : "above";
  const space = side === "below" ? below : above;

  if (!anchor || space < Math.min(desired, chrome + 46)) {
    dialog.removeAttribute("data-anchor-side");
    return;
  }

  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(anchor.x - width / 2, owner.innerWidth - VIEWPORT_MARGIN - width),
  );
  const limit = Math.min(space, available, MAX_HEIGHT);
  dialog.style.setProperty("--attanger-picker-left", `${left}px`);
  dialog.style.setProperty("--attanger-picker-limit", `${limit}px`);
  dialog.style.setProperty(
    "--attanger-picker-arrow",
    `${Math.max(16, Math.min(anchor.x - left, width - 16))}px`,
  );
  dialog.setAttribute("data-anchor-side", side);
  const top =
    side === "below"
      ? anchor.bottom + ANCHOR_GAP
      : anchor.top - ANCHOR_GAP - dialog.getBoundingClientRect().height;
  dialog.style.setProperty("--attanger-picker-top", `${top}px`);
}

function initializePicker(
  dialog: HTMLDialogElement,
  files: RecentDownload[],
  target: string,
  submit: (files: RecentDownload[]) => void,
  onExpand: () => void,
) {
  const doc = dialog.ownerDocument;
  const html = <K extends keyof HTMLElementTagNameMap>(
    name: K,
    id?: string,
  ) => {
    const element = doc.createElementNS(HTML, name) as HTMLElementTagNameMap[K];
    if (id) element.id = `attanger-download-${id}`;
    return element;
  };
  const text = (key: string, args?: Record<string, unknown>) =>
    getString(`attach-picker-${key}`, { args });
  const form = html("form", "form");
  dialog.id = "attanger-recent-download-picker";
  const header = html("header", "header");
  const icon = html("img", "icon");
  icon.src = `${CONTENT}/icons/attachNewFile.png`;
  icon.alt = "";
  const heading = html("div");
  const title = html("h1", "title");
  title.textContent = getString("attach-new-file");
  const destination = html("p", "target");
  destination.textContent = text("target", { target });
  destination.title = target;
  heading.append(title, destination);
  header.append(icon, heading);
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.setAttribute("aria-describedby", destination.id);

  const content = html("div", "content");
  const listHeading = html("div", "list-heading");
  const recent = html("strong", "recent");
  recent.textContent = text("recent");
  const order = html("span", "order");
  order.textContent = text("order");
  listHeading.append(recent, order);
  const list = html("div", "list");
  list.setAttribute("role", "group");
  list.setAttribute("aria-labelledby", recent.id);
  content.append(listHeading, list);

  const footer = html("footer", "footer");
  const status = html("div", "status");
  const more = html("button", "more");
  more.type = "button";
  more.setAttribute("aria-controls", list.id);
  const moreLabel = html("span");
  more.append(moreLabel);
  const count = html("span", "selected");
  count.setAttribute("role", "status");
  status.append(more, count);
  const actions = html("div", "actions");
  const cancel = html("button", "cancel");
  cancel.type = "button";
  const accept = html("button", "accept");
  accept.type = "submit";
  cancel.textContent = text("cancel");
  accept.textContent = text("accept");
  actions.append(cancel, accept);
  footer.append(status, actions);
  form.append(header, content, footer);
  dialog.append(form);

  const selected = new Set<RecentDownload>();
  if (files.length) selected.add(files[0]);
  const date = new Intl.DateTimeFormat(Zotero.locale, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const relative = new Intl.RelativeTimeFormat(Zotero.locale, {
    numeric: "auto",
  });
  const now = Date.now();
  const sizes = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"].map(
    (unit) =>
      new Intl.NumberFormat(Zotero.locale, {
        style: "unit",
        unit,
        unitDisplay: "short",
        maximumFractionDigits: 1,
      }),
  );
  const formatSize = (size: number) => {
    const unit = sizes.findIndex((_, i) => size < 1000 ** (i + 1));
    const index = unit < 0 ? sizes.length - 1 : unit;
    return sizes[index].format(size / 1000 ** index);
  };

  const updateSelection = () => {
    accept.disabled = selected.size === 0;
    count.textContent = text("selected", { count: selected.size });
  };

  let visible = 0;
  const appendFiles = (count: number) => {
    const next = Math.min(visible + count, files.length);
    const fragment = doc.createDocumentFragment();
    let first: HTMLInputElement | undefined;
    for (; visible < next; visible++) {
      const file = files[visible];
      const row = html("label");
      row.className = "attanger-download-row";
      const checkbox = html("input");
      checkbox.type = "checkbox";
      checkbox.checked = selected.has(file);
      if (visible === 0) checkbox.autofocus = true;
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selected.add(file);
        else selected.delete(file);
        updateSelection();
      });
      first ??= checkbox;

      const details = html("span");
      details.className = "attanger-download-details";
      const name = html("bdi");
      name.className = "attanger-download-name";
      name.textContent = PathUtils.filename(file.path);
      details.append(name);
      const folder = html("span");
      folder.className = "attanger-download-folder";
      folder.title = file.folder;
      const path = html("bdi");
      path.textContent = file.folder;
      folder.append(path);
      details.append(folder);

      const metadata = html("span");
      metadata.className = "attanger-download-metadata";
      const time = html("span");
      time.textContent = formatDownloadAge(relative, now, file.modified);
      time.title = date.format(file.modified);
      const size = html("span");
      size.textContent = formatSize(file.size);
      metadata.append(time, size);
      row.append(checkbox, details, metadata);
      fragment.append(row);
    }
    list.append(fragment);
    more.hidden = visible === files.length;
    moreLabel.textContent = text("more", {
      count: Math.min(files.length - visible, MORE_PAGE),
    });
    return first;
  };

  more.addEventListener("click", (event) => {
    const first = appendFiles(MORE_PAGE);
    onExpand();
    if (event.detail === 0) first?.focus();
    else if (more.hidden) accept.focus({ preventScroll: true });
  });
  cancel.addEventListener("click", () => submit([]));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (selected.size) submit(files.filter((file) => selected.has(file)));
  });
  appendFiles(FIRST_PAGE);
  updateSelection();
}

function formatDownloadAge(
  relative: Intl.RelativeTimeFormat,
  now: number,
  modified: number,
) {
  const seconds = (modified - now) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 365 * 86400],
    ["month", 30 * 86400],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  const [unit, interval] =
    units.find(([, interval]) => Math.abs(seconds) >= interval) ??
    units[units.length - 1];
  return relative.format(Math.trunc(seconds / interval), unit);
}
