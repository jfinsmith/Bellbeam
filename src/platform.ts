/** Thin bridge: Electron preload API when present, plain-browser fallbacks otherwise (used for development and tests). */
export interface Bridge {
  open(): Promise<{ name: string; path: string; bytes: Uint8Array } | null>;
  save(bytes: Uint8Array, name: string, path?: string, filters?: { name: string; extensions: string[] }[]): Promise<string | null>;
  claude(params: any): Promise<any>;
  setKey(key: string): Promise<boolean>;
  hasKey(): Promise<boolean>;
  onMenu(fn: (cmd: string) => void): void;
  onOpenFile(fn: (f: { name: string; path: string; bytes: Uint8Array }) => void): void;
}
const native = (window as any).bellbeam as Bridge | undefined;
export const isDesktop = !!native;

function pick(): Promise<File | null> {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/pdf,.pdf';
    i.onchange = () => res(i.files?.[0] || null); i.oncancel = () => res(null); i.click();
  });
}
const browser: Bridge = {
  async open() { const f = await pick(); return f ? { name: f.name, path: '', bytes: new Uint8Array(await f.arrayBuffer()) } : null; },
  async save(bytes, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes as BlobPart])); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); return name;
  },
  async claude(params) {
    const key = sessionStorage.getItem('bb.key'); if (!key) return { error: 'Add your Anthropic API key first (key button above).' };
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
    try { return await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as any); }
    catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return { error: 'That API key was rejected.' };
      if (e instanceof Anthropic.RateLimitError) return { error: 'Rate limited — try again in a moment.' };
      if (e instanceof Anthropic.APIError) return { error: `Claude API error ${e.status ?? ''}: ${e.message}` };
      return { error: String(e) };
    }
  },
  async setKey(k) { sessionStorage.setItem('bb.key', k); return true; },
  async hasKey() { return !!sessionStorage.getItem('bb.key'); },
  onMenu() {}, onOpenFile() {},
};
export const bridge: Bridge = native || browser;
