import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Anything else in an href opens a page of this app. */
export const isHttpUrl = (u?: string | null): u is string => !!u && /^https?:\/\//i.test(u);
