import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

/** Foot of a scroll-loaded list: calls `onLoad` near view, shows Loading… or a Retry line. */
export function ScrollLoader({
  hasMore,
  loading,
  failed = false,
  inBox = false,
  onLoad,
}: {
  hasMore: boolean;
  loading: boolean;
  failed?: boolean;
  /** The list scrolls inside its parent box, not the page. */
  inBox?: boolean;
  onLoad: () => void;
}) {
  const { t } = useTranslation();
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const load = useRef(onLoad);
  useEffect(() => {
    load.current = onLoad;
  });
  const armed = hasMore && !loading && !failed;
  // Fires once per arming, so a list still short of the screen keeps loading.
  useEffect(() => {
    if (!node || !armed) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        io.disconnect();
        load.current();
      },
      { root: inBox ? node.parentElement : null, rootMargin: inBox ? '100px' : '400px' },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [node, armed, inBox]);

  return (
    <div ref={setNode} className="flex items-center justify-center gap-3 px-4 py-2 text-[12px] text-[var(--color-muted-foreground)] empty:h-px empty:p-0">
      {hasMore && loading && t('common.loading', { defaultValue: 'Loading…' })}
      {hasMore && !loading && failed && (
        <>
          {t('common.loadMoreFailed', { defaultValue: "Couldn't load more." })}
          <Button size="xs" variant="outline" onClick={onLoad}>
            {t('common.retry', { defaultValue: 'Retry' })}
          </Button>
        </>
      )}
    </div>
  );
}
