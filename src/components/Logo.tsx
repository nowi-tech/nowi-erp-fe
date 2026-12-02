import { cn } from '@/lib/utils';
import { APP_NAME, LOGO_URL } from '@/lib/instance';

type LogoSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZES: Record<LogoSize, string> = {
  sm: 'h-5',
  md: 'h-7',
  lg: 'h-10',
  xl: 'h-16',
};

const TEXT_SIZES: Record<LogoSize, string> = {
  sm: 'text-sm',
  md: 'text-lg',
  lg: 'text-2xl',
  xl: 'text-4xl',
};

export default function Logo({
  size = 'md',
  className,
}: {
  size?: LogoSize;
  className?: string;
}) {
  if (!LOGO_URL) {
    return (
      <span className={cn(TEXT_SIZES[size], 'font-semibold tracking-tight select-none', className)}>
        {APP_NAME}
      </span>
    );
  }
  return (
    <img
      src={LOGO_URL}
      alt={APP_NAME}
      className={cn(SIZES[size], 'w-auto select-none', className)}
      draggable={false}
    />
  );
}
