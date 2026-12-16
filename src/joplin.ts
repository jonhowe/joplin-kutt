import type { MenuItem } from 'api/types';
import type { SettingsApi } from './settings';
import type { FetchImpl } from './services/http';

export type ToastType = 'info' | 'success' | 'error';

export interface DialogsApi {
  create(id: string): Promise<string>;
  setHtml(handle: string, html: string): Promise<unknown>;
  setButtons(handle: string, buttons: { id: string; title: string }[]): Promise<unknown>;
  setFitToContent(handle: string, fit: boolean): Promise<unknown>;
  open(handle: string): Promise<{ id: string }>;
  showMessageBox(message: string): Promise<number>;
}

export interface JoplinApi {
  fetch: FetchImpl;
  settings: SettingsApi;
  data: {
    get(path: string[], query: { fields: string[] }): Promise<unknown>;
    put(path: string[], query: null, body: { is_shared: 0 }): Promise<unknown>;
    userDataGet<T>(type: 1, id: string, key: string): Promise<T>;
    userDataSet<T>(type: 1, id: string, key: string, value: T): Promise<void>;
    userDataDelete(type: 1, id: string, key: string): Promise<void>;
  };
  workspace: {
    selectedNote(): Promise<{ id?: string } | null>;
    selectedNoteIds(): Promise<string[]>;
    onNoteChange(callback: (event: { id: string; event: number }) => void): Promise<unknown>;
    onSyncComplete(callback: () => void): Promise<unknown>;
    filterEditorContextMenu(handler: (menu: { items: { commandName?: string; commandArgs?: unknown[]; label?: string }[] }) => Promise<unknown>): void;
  };
  commands: {
    register(command: { name: string; label: string; iconName?: string; enabledCondition?: string; execute(noteIds?: string[]): Promise<void> }): Promise<void>;
    execute(name: string, argument: string | string[]): Promise<unknown>;
  };
  clipboard: { writeText(text: string): Promise<void> };
  showToast(toast: { message: string; type: ToastType; duration?: number }): Promise<void>;
  dialogs: DialogsApi;
  createToolsMenu(id: string, label: string, items: MenuItem[]): Promise<void>;
  createNoteMenuItem(id: string, command: string): Promise<unknown>;
  createNoteToolbarButton(id: string, command: string): Promise<unknown>;
}
