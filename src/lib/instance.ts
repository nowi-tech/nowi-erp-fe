// Per-deployment settings: one codebase, one Vercel project per factory.

export const APP_NAME: string = import.meta.env.VITE_APP_NAME;
export const LOGO_URL: string = import.meta.env.VITE_LOGO_URL;

/** What this deployment hides: sidebar section ids and page paths, e.g. `analytics,/admin/edit-requests`. */
const hidden: string[] = (import.meta.env.VITE_HIDE_NAV ?? '')
  .split(',')
  .map((s: string) => s.trim())
  .filter(Boolean);
export const HIDDEN_SECTIONS = new Set(hidden.filter((h) => !h.startsWith('/')));
export const HIDDEN_PATHS = new Set(hidden.filter((h) => h.startsWith('/')));

/** A new design may be submitted without a fabric (set per deployment). */
export const FABRIC_OPTIONAL = import.meta.env.VITE_FABRIC_OPTIONAL === 'true';

/** Styles stop at sample approval: no cataloguing, live or My work (set per deployment). */
export const SAMPLING_ONLY = import.meta.env.VITE_SAMPLING_ONLY === 'true';
export const HIDDEN_STYLE_TABS: string[] = SAMPLING_ONLY ? ['my_work', 'cataloguing', 'live'] : [];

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
