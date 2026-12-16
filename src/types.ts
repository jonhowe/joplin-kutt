export interface LinkRecord {
  shareId: string;
  publicUrl: string;
  kuttId: string;
  shortUrl: string;
  owned: boolean;
  createdAt: number;
  verifiedAt: number;
  removeWhenUnpublished: boolean;
}

export interface LinkIndexEntry extends LinkRecord {
  noteId: string;
}

export interface PluginState {
  baselineShareIds: string[] | null;
  linkIndex: Record<string, LinkIndexEntry>;
}

export interface KuttLink {
  id: string;
  address: string;
  link: string;
  target: string;
  visit_count?: number;
}

export interface KuttSettings {
  serverUrl: string;
  allowInsecureHttp: boolean;
  apiKey: string;
  domain: string;
  autoShorten: boolean;
  autoCopy: boolean;
  reuseLinks: boolean;
  customSlugs: boolean;
  deleteOnUnpublish: boolean;
  debug: boolean;
}
