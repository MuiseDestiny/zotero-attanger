import { config } from "../package.json";
import { getString, initLocale } from "./utils/locale";
import {
  registerPrefsScripts,
  unregisterPrefsScripts,
} from "./modules/preferenceScript";
import Menu from "./modules/menu";
import { initializeWorkMode } from "./utils/workMode";
// import { getPref } from "./utils/prefs";

async function onStartup() {
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ]);
  if (!addon.data.alive) return;
  initLocale();
  initializeWorkMode();
  Zotero.PreferencePanes.register({
    pluginID: config.addonID,
    src: rootURI + "chrome/content/preferences.xhtml",
    label: "Attanger",
    image: `chrome://${config.addonRef}/content/icons/favicon.png`,
    // defaultXUL: true,
  });
  for (const win of Zotero.getMainWindows()) ztoolkit.Menu.attach(win.document);
  addon.data.menu = new Menu();
}

async function onMainWindowLoad(win: Window): Promise<void> {
  if (addon.data.alive) ztoolkit.Menu.attach(win.document);
}

async function onMainWindowUnload(win: Window): Promise<void> {
  ztoolkit.Menu.detach(win.document);
}

function onShutdown(): void {
  unregisterPrefsScripts();
  addon.data.menu?.dispose();
  ztoolkit.unregisterAll();
  addon.data.dialog?.window?.close();
  // Remove addon object
  addon.data.alive = false;
  delete Zotero[config.addonInstance];
}

/**
 * This function is just an example of dispatcher for Preference UI events.
 * Any operations should be placed in a function to keep this funcion clear.
 * @param type event type
 * @param data event data
 */
async function onPrefsEvent(type: string, data: { [key: string]: any }) {
  switch (type) {
    case "load":
      registerPrefsScripts(data.window);
      break;
    default:
      return;
  }
}

export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onPrefsEvent,
};
