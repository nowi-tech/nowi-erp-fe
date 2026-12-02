// Per-deployment settings: one codebase, one Vercel project per factory.

export const APP_NAME: string = import.meta.env.VITE_APP_NAME;
export const LOGO_URL: string = import.meta.env.VITE_LOGO_URL;

/** Sidebar section ids this deployment hides, e.g. `analytics,returns`. */
export const HIDDEN_SECTIONS = new Set(
  (import.meta.env.VITE_HIDE_SECTIONS ?? '')
    .split(',')
    .map((s: string) => s.trim())
    .filter(Boolean),
);

export interface Instance {
  name: string;
  url: string;
  current: boolean;
}

/** `Nowi=https://erp.nowi.fashion,Acme=https://erp.acme.in` → the factory switcher; empty when fewer than two. */
export const INSTANCES: Instance[] = (() => {
  const list = (import.meta.env.VITE_INSTANCES ?? '')
    .split(',')
    .map((pair: string) => {
      const at = pair.indexOf('=');
      return { name: pair.slice(0, at).trim(), url: pair.slice(at + 1).trim().replace(/\/$/, '') };
    })
    .filter((i: { name: string; url: string }) => i.name && i.url.startsWith('http'))
    .map((i: { name: string; url: string }) => ({ ...i, current: i.url === window.location.origin }));
  return list.length > 1 ? list : [];
})();
