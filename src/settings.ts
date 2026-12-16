import type { KuttSettings, PluginState } from './types';

interface SettingItem {
  value: string | boolean | PluginState;
  type: 2 | 3 | 5; // Joplin SettingItemType: String, Bool, Object
  label: string;
  public: boolean;
  secure?: boolean;
  section?: string;
  description?: string;
}

export interface SettingsApi {
  registerSection(name: string, section: { label: string; iconName: string }): Promise<void>;
  registerSettings(items: Record<string, SettingItem>): Promise<void>;
  values(keys: string[]): Promise<Record<string, unknown>>;
  value(key: string): Promise<unknown>;
  setValue(key: string, value: PluginState): Promise<void>;
  globalValues(keys: string[]): Promise<unknown[]>;
}

const kuttItems = {
  serverUrl: text('Kutt server URL', 'Origin only, for example https://go.example.com. Use HTTPS for servers on another computer.'),
  allowInsecureHttp: bool('I accept the risk of using plain HTTP', false,
    'Allows plain HTTP to remote Kutt and Joplin servers. Anyone who can observe the traffic can read API keys, passwords, and session tokens. HTTPS certificates are still verified.'),
  apiKey: text('Kutt API key', 'From Kutt Settings, API key. Stored in the system keychain when Joplin has one. Regenerating the key in Kutt invalidates this value.', true),
  domain: text('Custom short domain', 'Optional Kutt custom-domain hostname, such as go.example.com. Leave empty to use the Kutt default domain.'),
  autoShorten: bool('Automatically shorten newly published notes', true, 'Applies only to notes published after this plugin has seen the current share list. It does not publish notes and does not backfill older shares.'),
  autoCopy: bool('Copy short URL to the clipboard', true),
  reuseLinks: bool('Reuse an existing Kutt link for the same URL', true),
  customSlugs: bool('Generate slugs from note titles', false),
  deleteOnUnpublish: bool('Delete Kutt links this plugin created when notes are unpublished', false, 'Off by default. Only links this plugin created are deleted. Links that were reused are kept. The Unpublish command deletes a link this plugin created after you confirm, regardless of this setting.'),
  debug: bool('Debug logging', false),
} satisfies Record<keyof KuttSettings, SettingItem>;

function text(label: string, description: string, secure = false): SettingItem {
  return { value: '', type: 2, label, description, secure, public: true, section: 'kutt' };
}

function bool(label: string, value: boolean, description?: string): SettingItem {
  return { value, type: 3, label, description, public: true, section: 'kutt' };
}

export function emptyState(): PluginState {
  return { baselineShareIds: null, linkIndex: {} };
}

export async function registerSettings(settings: SettingsApi): Promise<void> {
  await settings.registerSection('kutt', { label: 'Kutt', iconName: 'fas fa-link' });
  await settings.registerSettings({
    ...kuttItems,
    joplinPassword: text('Joplin Server password', "Required to unpublish from this plugin on Joplin Server and Joplin Cloud. Email and server URL come from Joplin's sync settings. Not required for Joplin Server SAML. Stored in the system keychain when Joplin has one. Never written to notes.", true),
    state: { value: emptyState(), type: 5, public: false, label: 'Link index' },
  });
}

const kuttKeys = Object.keys(kuttItems);

export async function readKuttSettings(settings: SettingsApi): Promise<KuttSettings> {
  return await settings.values(kuttKeys) as unknown as KuttSettings;
}
