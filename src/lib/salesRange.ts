import { useSyncExternalStore } from 'react';

/** The date range picked on Sales KPIs, Fulfilment or ORR, shared by all three while the app is open. Empty = each page's own default. */
let picked = { from: '', to: '' };
const listeners = new Set<() => void>();

export function setPickedRange(from: string, to: string): void {
  picked = { from, to };
  listeners.forEach((l) => l());
}

export function usePickedRange(): { from: string; to: string } {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => picked,
  );
}
