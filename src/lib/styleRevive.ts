import type { TFunction } from 'i18next';
import type { Style } from '@/api/types';

/** What reviving this held style will do, for the confirm dialog. */
export function reviveMessage(t: TFunction, style: Pick<Style, 'parkedFrom'>): string {
  if (style.parkedFrom && style.parkedFrom !== 'draft') {
    return t('admin.styles.revive.restore', {
      defaultValue: 'This puts the style back in {{stage}}. Its listings stay off.',
      stage: t(`admin.styles.lifecycle.${style.parkedFrom}`, { defaultValue: style.parkedFrom.replace(/_/g, ' ') }),
    });
  }
  return t('admin.styles.revive.restart', {
    defaultValue: 'This resets sampling and cataloguing progress and starts the style again.',
  });
}
