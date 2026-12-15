import {
  BasicTool,
  DebugBridge,
  KeyboardManager,
  PatchHelper,
  ProgressWindowHelper,
} from "zotero-plugin-toolkit";
import { config } from "../../package.json";
import { LegacyMenu } from "./toolkitMenu";

export function createZToolkit() {
  const base = new BasicTool();
  base.basicOptions.log.prefix = `[${config.addonName}]`;
  base.basicOptions.log.disableConsole = __env__ === "production";
  // KeyboardManager registers reader listeners during construction.
  base.basicOptions.api.pluginID = config.addonID;
  const Keyboard = new KeyboardManager(base);
  const Menu = new LegacyMenu();
  const ProgressWindow = ProgressWindowHelper;
  ProgressWindow.setIconURI(
    "default",
    `chrome://${config.addonRef}/content/icons/favicon.png`,
  );
  ProgressWindow.setIconURI("success", "chrome://zotero/skin/tick@2x.png");
  ProgressWindow.setIconURI("fail", "chrome://zotero/skin/cross.png");

  // scripts/server.mjs uses this for local hot reload only.
  const devBridge = __env__ === "development" ? DebugBridge : undefined;
  devBridge?.register();
  return Object.assign(base, {
    Keyboard,
    Patch: PatchHelper,
    Menu,
    ProgressWindow,
    unregisterAll() {
      Menu.unregisterAll();
      Keyboard.unregisterAll();
      // Toolkit 6 clears key listeners but retains its plugin observer.
      for (const callback of base.basicOptions.listeners.callbacks
        .onPluginUnload)
        base.removeListenerCallback("onPluginUnload", callback);
      devBridge?.unregister();
    },
  });
}
