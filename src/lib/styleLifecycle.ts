import { FACTORY_MODE } from '@/lib/instance';

/** i18n key for a style's stage. On a factory, ready for production without a sample sign-off (a PO style) reads "Approved". */
export const lifecycleKey = (lifecycle: string, signedOff: boolean) =>
  FACTORY_MODE && lifecycle === 'sample_approved' && !signedOff
    ? 'admin.styles.lifecycle.approved'
    : `admin.styles.lifecycle.${lifecycle}`;
