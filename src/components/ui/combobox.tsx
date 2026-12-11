import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ComboboxOption<V extends string | number = string | number> {
  value: V;
  /** The text shown in the list and the trigger when selected. */
  label: string;
  /** Optional sublabel rendered as small muted text below the label. */
  sublabel?: string;
  /** Optional leading JSX (e.g. a thumbnail / avatar) shown before the label. */
  leading?: ReactNode;
  /** Optional right-aligned pill / badge JSX. */
  trailing?: ReactNode;
  /** Optional extra haystack text for searching that isn't shown. */
  searchText?: string;
  disabled?: boolean;
}

interface Props<V extends string | number = string | number> {
  value: V | null;
  options: ComboboxOption<V>[];
  onChange: (next: V | null) => void;
  /**
   * Fires when the user clicks the first-row "+ Add" action.
   * The `typed` arg is the current search query — pass it through so
   * the create modal (or free-text commit) can prefill the name field.
   * When the typed value is empty, this is the generic "+ Add new" path.
   */
  onAddNew?: (typed: string) => void;
  /** Enter with no match calls `onAddNew`; false makes the "+ Add" row click the only way to add. */
  addOnEnter?: boolean;
  /**
   * Label shown for the generic "+ Add new" row (empty query).
   * When the user has typed something with no match, the label
   * auto-switches to `+ Add "<typed value>"` regardless of this prop.
   */
  addNewLabel?: string;
  /** Show the add row (labelled `addNewLabel`) only after a search that matched nothing. */
  addOnlyWhenNoMatch?: boolean;
  /**
   * Fires as the user types. Pair with `serverFiltered` to search server-side
   * instead of loading one capped page and filtering it in the browser — the
   * only workable shape once the list outgrows a page.
   */
  onQueryChange?: (q: string) => void;
  /** `options` already match the query — skip the local filter entirely. */
  serverFiltered?: boolean;
  /** A server search is in flight; shows a searching row instead of "no matches". */
  loading?: boolean;
  placeholder?: string;
  emptyLabel?: string;
  /** Row text while `loading`. */
  loadingLabel?: string;
  disabled?: boolean;
  /** Tailwind className for the trigger. */
  className?: string;
  /** ARIA label for the trigger button. */
  ariaLabel?: string;
}

/**
 * Searchable combobox primitive. Used for the Category and Fabric
 * pickers on the intake form. Built locally (no Radix Combobox yet)
 * but follows the same keyboard contract:
 *   - Enter / Space opens; Esc closes; ↑/↓ moves the active row;
 *     Enter selects; typing filters; clicking outside closes.
 *
 * Visual:
 *   ┌────────────────────────── ▾ ┐
 *   │ <Selected label>             │
 *   └──────────────────────────────┘
 *      ▼ open
 *   ┌──────────────────────────────┐
 *   │ 🔍 [search]                   │
 *   ├──────────────────────────────┤
 *   │ + Add new <thing>            │
 *   │ ─────────────                │
 *   │ Option A           pill      │
 *   │ Option B           pill      │
 *   └──────────────────────────────┘
 */
export function Combobox<V extends string | number = string | number>({
  value,
  options,
  onChange,
  onAddNew,
  addOnlyWhenNoMatch = false,
  addOnEnter = true,
  addNewLabel,
  onQueryChange,
  serverFiltered = false,
  loading = false,
  placeholder = 'Select…',
  emptyLabel = 'No matches.',
  loadingLabel = 'Searching…',
  disabled = false,
  className,
  ariaLabel,
}: Props<V>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  // The menu is portalled to <body> so an ancestor `overflow:auto` (e.g. a
  // Dialog's scroll container) can't clip it. Track the trigger's rect to
  // position the fixed menu directly under it.
  const [menuRect, setMenuRect] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    listMax: number;
  } | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    // Server-filtered lists are a page of matches, not the whole set — filtering
    // them again would hide rows the server deliberately returned.
    if (serverFiltered) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      const hay =
        `${o.label} ${o.sublabel ?? ''} ${o.searchText ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query, serverFiltered]);

  // Reset active index whenever the visible list changes.
  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  // Outside click → close.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      // The menu lives in a body portal, so a click inside it is NOT inside
      // rootRef — check the portal explicitly too.
      if (!rootRef.current?.contains(t) && !dropdownRef.current?.contains(t)) {
        // Clear the query on close (mirrors close() used by Esc/selection) so
        // reopening shows the full option list, not a stale pre-filtered one.
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Focus the search input on open.
  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  // Position the portalled menu under the trigger; recompute on open and on
  // scroll/resize so it tracks (the trigger may sit in a scrolling Dialog).
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = rootRef.current?.getBoundingClientRect();
      if (!r) return;
      // Search + add rows take ~100px above a list of up to 260px; flip up when below can't hold it.
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const up = below < 360 && above > below;
      setMenuRect({
        ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
        left: r.left,
        width: r.width,
        listMax: Math.max(120, Math.min(260, (up ? above : below) - 100)),
      });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  // Escape while the menu is open closes ONLY the menu — it must not bubble
  // to an ancestor <Dialog>, whose window-level keydown listener would
  // otherwise also fire its discard-confirm. Capture on window so this runs
  // before that bubble-phase listener, then stop the event right here. (The
  // menu is portalled to <body>, so React's synthetic stopPropagation can't
  // be relied on to reach the window listener.)
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [open, close]);

  const commit = useCallback(
    (opt: ComboboxOption<V>) => {
      onChange(opt.value);
      close();
    },
    [onChange, close],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    // Escape is handled by the capture-phase window listener above so it
    // never bubbles to an ancestor Dialog — don't duplicate it here.
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Treat the query as NEW only when nothing matched it — then "+ Add" is
      // the only sensible reading of Enter, and the picker still feels free-form.
      // Falling through on any non-exact query meant typing "raj" and pressing
      // Enter opened "add new" while Rajesh Kumar sat highlighted right below:
      // one keystroke from a duplicate record.
      const q = query.trim();
      if (q && filtered.length === 0 && onAddNew) {
        if (!addOnEnter) return;
        close();
        onAddNew(q);
        return;
      }
      const o = filtered[activeIdx];
      if (o && !o.disabled) commit(o);
    }
  };

  const trimmedQuery = query.trim();
  const exactMatch = useMemo(
    () =>
      trimmedQuery
        ? filtered.find(
            (o) => o.label.toLowerCase() === trimmedQuery.toLowerCase(),
          )
        : undefined,
    [filtered, trimmedQuery],
  );
  // "+ Add ..." row label switches to the typed value when there's no
  // exact match in the list. Empty query → generic "Add new" label.
  const addRowLabel = addOnlyWhenNoMatch
    ? trimmedQuery && !loading && filtered.length === 0
      ? (addNewLabel ?? 'Add new')
      : null
    : trimmedQuery
    ? exactMatch
      ? null
      : `Add "${trimmedQuery}"`
    : (addNewLabel ?? 'Add new');

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        className={cn(
          'flex w-full h-12 items-center justify-between gap-2 rounded-[10px] border border-[var(--color-input)] bg-white px-3.5 py-2 text-left text-[15px] text-[var(--color-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        <span
          className={cn(
            'truncate',
            !selected && 'text-[var(--color-muted-foreground)]',
          )}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={16}
          className="shrink-0 text-[var(--color-muted-foreground)]"
        />
      </button>

      {open &&
        menuRect &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: menuRect.top,
              bottom: menuRect.bottom,
              left: menuRect.left,
              width: menuRect.width,
            }}
            className="z-50 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-lg"
            role="listbox"
          >
            <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-2.5 py-2">
              <Search
                size={14}
                className="shrink-0 text-[var(--color-muted-foreground)]"
              />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  onQueryChange?.(e.target.value);
                }}
                onKeyDown={onKeyDown}
                placeholder="Search…"
                className="w-full bg-transparent text-[14px] focus:outline-none placeholder:text-[var(--color-muted-foreground)]"
              />
            </div>

            <div className="overflow-y-auto py-1" style={{ maxHeight: menuRect.listMax }}>
              {onAddNew && addRowLabel && (
                <button
                  type="button"
                  onClick={() => {
                    const typed = trimmedQuery;
                    close();
                    onAddNew(typed);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[14px] text-[var(--color-primary)] hover:bg-[var(--color-muted)]"
                >
                  <Plus size={14} />
                  <span className="font-medium">{addRowLabel}</span>
                </button>
              )}
              {onAddNew && addRowLabel && filtered.length > 0 && (
                <div className="my-1 border-t border-[var(--color-border)]" />
              )}

              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-[13px] text-[var(--color-muted-foreground)]">
                  {loading ? loadingLabel : emptyLabel}
                </div>
              ) : (
                filtered.map((o, idx) => {
                  const isSelected = o.value === value;
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={String(o.value)}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={o.disabled}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => commit(o)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[14px]',
                        o.disabled
                          ? 'cursor-not-allowed opacity-50'
                          : 'cursor-pointer',
                        isActive
                          ? 'bg-[var(--color-muted)]'
                          : 'hover:bg-[var(--color-muted)]',
                      )}
                    >
                      {o.leading && (
                        <span className="shrink-0">{o.leading}</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[var(--color-foreground)]">
                          {o.label}
                        </span>
                        {o.sublabel && (
                          <span className="block truncate text-[12px] text-[var(--color-muted-foreground)]">
                            {o.sublabel}
                          </span>
                        )}
                      </span>
                      {o.trailing && (
                        <span className="shrink-0">{o.trailing}</span>
                      )}
                      {isSelected && !o.trailing && (
                        <Check
                          size={14}
                          className="shrink-0 text-[var(--color-primary)]"
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
