/** i18n key for a style's stage. Ready for production without a sample sign-off (a PO style) reads "Approved". */
export const lifecycleKey = (lifecycle: string, signedOff: boolean) =>
  lifecycle === 'sample_approved' && !signedOff
    ? 'admin.styles.lifecycle.approved'
    : `admin.styles.lifecycle.${lifecycle}`;
