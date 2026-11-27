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
  // JobTread: JobTread's API allows browser requests, so the plain-browser build can call it directly
  async jt(query: object) {
    const key = sessionStorage.getItem('bb.jt.key'); if (!key) return { error: 'Connect to JobTread first.' };
    try {
      const res = await fetch((window as any).__JT_API || 'https://api.jobtread.com/pave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: { $: { grantKey: key }, ...query } }) });
      const text = await res.text(); if (!res.ok) return { error: text.slice(0, 500) || `JobTread answered ${res.status}` };
      return { data: JSON.parse(text) };
    } catch (e) { return { error: `Could not reach JobTread: ${(e as Error).message}` }; }
  },
  async jtSetKey(k: string) { if (k) sessionStorage.setItem('bb.jt.key', k); else sessionStorage.removeItem('bb.jt.key'); return true; },
  async jtHasKey() { return !!sessionStorage.getItem('bb.jt.key'); },
  async httpGet(url: string) { try { const r = await fetch(url); if (!r.ok) return { error: `Download failed (${r.status})` }; return { bytes: new Uint8Array(await r.arrayBuffer()) }; } catch (e) { return { error: (e as Error).message }; } },
  async httpSend(url: string, method: string, headers: Record<string, string>, bytes: Uint8Array) { try { const r = await fetch(url, { method, headers, body: bytes as BodyInit }); return r.ok ? { ok: true } : { error: `storage answered ${r.status}` }; } catch (e) { return { error: (e as Error).message }; } },
} as Bridge;
export const bridge: Bridge = native || browser;
