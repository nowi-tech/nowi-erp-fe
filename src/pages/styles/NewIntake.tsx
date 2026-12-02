import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';

import StyleIntakeForm, {
  type StyleIntakeFormHandle,
  type SubmissionForkMode,
} from '@/components/styles/StyleIntakeForm';
import { fineCategoryLabel } from '@/components/styles/intake/categoryOptions';

import { createStyle, listFabrics } from '@/api/styles';
import { listCategories } from '@/api/categories';
import { listCollections } from '@/api/collections';
import type {
  CategoryWithStyleCode,
  Collection,
  Fabric,
  StyleSource,
} from '@/api/types';
import { FACTORY_MODE } from '@/lib/instance';
import { cn } from '@/lib/utils';

/**
 * Style intake page — thin wrapper around the shared
 * `<StyleIntakeForm>`. Owns the page chrome (breadcrumb, h1, source
 * toggle, reviewer card, sticky footer); the form itself is the
 * exact same component the edit modal renders, so the two flows
 * never drift apart.
 */
export default function NewIntake() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();

  // China-import is hidden from the UI for now: the source toggle is gone, so
  // the source is fixed at mount. `?source=china_import` still opens the china
  // form for the (nav-hidden) /china-import registry's "New" button.
  const source: StyleSource =
    (params.get('source') as StyleSource | null) === 'china_import'
      ? 'china_import'
      : 'sampling';
  const [fabrics, setFabrics] = useState<Fabric[]>([]);
  const [categories, setCategories] = useState<CategoryWithStyleCode[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [busy, setBusy] = useState<null | 'draft' | 'submit'>(null);
  const [err, setErr] = useState<string | null>(null);
  const [valid, setValid] = useState(false);
  const [categoryCodeForChip, setCategoryCodeForChip] = useState<string | null>(
    null,
  );
  // Which submission path the form is on (new / colour / based-on). All
  // three land at the same Approval #1 — the sticky footer's submit verb
  // adapts so the action reads true to the choice.
  const [forkMode, setForkMode] = useState<SubmissionForkMode>(FACTORY_MODE ? 'for_brand' : 'new');

  const formRef = useRef<StyleIntakeFormHandle>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadLists = useCallback(async () => {
    const [fb, cats, cols] = await Promise.allSettled([
      listFabrics(),
      listCategories(),
      listCollections(),
    ]);
    if (fb.status === 'fulfilled') setFabrics(fb.value);
    if (cats.status === 'fulfilled') setCategories(cats.value);
    if (cols.status === 'fulfilled') setCollections(cols.value);
    setLoadFailed([fb, cats, cols].some((r) => r.status === 'rejected'));
  }, []);
  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const save = async (mode: 'draft' | 'submit') => {
    if (!valid) {
      setErr(t('admin.styles.intake.needsRequired'));
      return;
    }
    setBusy(mode);
    setErr(null);
    try {
      const created = await formRef.current?.submit();
      if (!created) return;
      toast.show(
        mode === 'draft'
          ? t('admin.styles.intake.createdToast')
          : t('admin.styles.intake.submittedToast'),
        'success',
      );
      navigate(`/styles/${created.styleId ?? created.id}`);
    } catch (e: unknown) {
      const m =
        (e as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message ?? t('admin.styles.intake.saveError');
      setErr(Array.isArray(m) ? m.join(', ') : String(m));
    } finally {
      setBusy(null);
    }
  };

  const submitDisabled = !valid;
  // Submit verb reacts to the fork. The colour / based-on paths spell out
  // what they do; new-design / china just submit for approval.
  const submitLabel =
    source === 'china_import' || forkMode === 'new' || forkMode === 'for_brand'
      ? t('admin.styles.intake.submitForApproval')
      : forkMode === 'colour'
        ? t('admin.styles.intake.fork.submitColour')
        : t('admin.styles.intake.fork.submitBasedOn');
  // The fork paths have more than one possible blocker (a resolved source
  // style AND a working name — plus a colour for the colour fork), so the
  // hint stays inclusive rather than pin-pointing only the target, which
  // misled users who'd already picked the style.
  const footerHint = !submitDisabled
    ? t('admin.styles.intake.readyHint')
    : // A relive asks for nothing else — the old style # IS the submission.
      forkMode === 'relive'
      ? t('admin.styles.intake.fork.needsRelive')
      : forkMode === 'third_party_manufactured'
        ? t('admin.styles.intake.fork.needsFactoryAndFields', {
            defaultValue: 'Choose who made it and complete the required fields to submit.',
          })
        : forkMode === 'for_brand'
          ? t('admin.styles.intake.fork.needsBrandAndFields')
        : forkMode !== 'new' && source !== 'china_import'
          ? t('admin.styles.intake.fork.needsTargetAndFields', {
              defaultValue:
                'Pick the source style and complete the required fields to submit.',
            })
          : t('admin.styles.intake.needsRequired');

  return (
    <div className="mx-auto w-full max-w-[1280px] px-3 pb-32 sm:px-4">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1 pt-4 text-[12px] text-[var(--color-muted-foreground)]"
      >
        <Link
          to="/styles"
          className="hover:text-[var(--color-foreground)] hover:underline"
        >
          {t('admin.styles.intake.breadcrumbStyles')}
        </Link>
        <ChevronRight size={12} />
        <span className="text-[var(--color-foreground)]">
          {t('admin.styles.intake.breadcrumbNewIntake')}
        </span>
      </nav>

      <header className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="font-serif text-[26px] leading-tight text-[var(--color-primary)] sm:text-[28px]">
          {t('admin.styles.intake.h1')}
        </h1>
      </header>


      {loadFailed && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-stuck-ink)]/30 bg-[var(--status-stuck-bg)] px-3 py-2 text-[13px] text-[var(--status-stuck-ink)]">
          {t('admin.styles.intake.listsFailed', {
            defaultValue: "Couldn't load the category, fabric and collection lists.",
          })}
          <Button variant="outline" size="sm" onClick={() => void loadLists()}>
            {t('admin.styles.intake.retry', { defaultValue: 'Retry' })}
          </Button>
        </div>
      )}

      {err && (
        <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--status-stuck-ink)]/30 bg-[var(--status-stuck-bg)] px-3 py-2 text-[13px] text-[var(--status-stuck-ink)]">
          {err}
        </div>
      )}

      <div className="mt-4">
        <StyleIntakeForm
          ref={formRef}
          source={source}
          fabrics={fabrics}
          categories={categories}
          collections={collections}
          onFabricsChanged={setFabrics}
          onCategoriesChanged={setCategories}
          onCollectionsChanged={setCollections}
          onValidityChange={(next) => {
            setValid(next);
            // Mirror the just-categorized code for the footer chip.
            // Re-read on every validity tick — cheap, and the form
            // doesn't expose a more granular change event.
            setCategoryCodeForChip(formRef.current?.getCategoryCode() ?? null);
          }}
          onSaved={() => {
            /* navigate-on-success happens in `save()` */
          }}
          apiCall={(payload) =>
            createStyle(payload as Parameters<typeof createStyle>[0])
          }
          onForkModeChange={setForkMode}
        />
      </div>

      {/* Sticky footer */}
      <div
        className={cn(
          'fixed inset-x-0 bottom-0 z-20 border-t border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur',
        )}
      >
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-3 py-3 sm:px-4">
          <span
            className={cn(
              'text-[12px] sm:text-[13px]',
              submitDisabled
                ? 'text-[var(--color-muted-foreground)]'
                : 'text-[var(--color-foreground)]',
            )}
          >
            {!submitDisabled && categoryCodeForChip && (
              <span className="mr-2 inline-flex items-center rounded-full bg-[var(--color-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-foreground)]">
                {fineCategoryLabel(String(categoryCodeForChip))}
              </span>
            )}
            {footerHint}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null || submitDisabled}
              onClick={() => void save('draft')}
            >
              {busy === 'draft'
                ? t('common.saving')
                : t('admin.styles.intake.saveDraft')}
            </Button>
            <Button
              size="sm"
              disabled={busy !== null || submitDisabled}
              onClick={() => void save('submit')}
            >
              {busy === 'submit' ? t('common.saving') : submitLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
