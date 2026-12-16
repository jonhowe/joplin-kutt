import joplin from 'api';
import { MenuItemLocation, ToastType, ToolbarButtonLocation } from 'api/types';
import type { JoplinApi } from './joplin';
import { registerCommands } from './commands';
import { registerSettings } from './settings';
import { desktopFetch } from './services/desktopFetch';
import { createJoplinShares } from './services/joplinShares';
import { createLifecycle } from './services/lifecycle';
import { createShortener } from './services/shorten';
import { createStore } from './services/store';
import { createLog } from './utils/log';

joplin.plugins.register({
  onStart: async () => {
    const log = createLog(joplin.settings);
    try {
      await registerSettings(joplin.settings);
      const shares = createJoplinShares(joplin);
      const store = createStore(joplin, shares.notePublishState);
      const shortenNote = createShortener(joplin.settings, shares, store, log, desktopFetch);
      const toastTypes = { info: ToastType.Info, success: ToastType.Success, error: ToastType.Error };
      const api: JoplinApi = {
        fetch: desktopFetch,
        settings: joplin.settings, data: joplin.data, workspace: joplin.workspace,
        commands: joplin.commands, clipboard: joplin.clipboard,
        dialogs: joplin.views.dialogs,
        createToolsMenu: (id, label, items) => joplin.views.menus.create(id, label, items, MenuItemLocation.Tools),
        createNoteMenuItem: (id, command) => joplin.views.menuItems.create(id, command, MenuItemLocation.NoteListContextMenu),
        createNoteToolbarButton: (id, command) => joplin.views.toolbarButtons.create(id, command, ToolbarButtonLocation.NoteToolbar),
        showToast: toast => joplin.views.dialogs.showToast({ ...toast, type: toastTypes[toast.type] }),
      };
      const lifecycle = createLifecycle(api, shares, store, shortenNote, log);
      await registerCommands(api, shares, store, shortenNote, lifecycle, log);
      await lifecycle.watch();
    } catch (error) {
      await log.error(error);
    }
  },
});
