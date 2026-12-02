import { cn } from '@/lib/utils';
import { APP_NAME, LOGO_URL } from '@/lib/instance';

type LogoSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZES: Record<LogoSize, string> = {
  sm: 'h-5',
  md: 'h-7',
  lg: 'h-10',
  xl: 'h-16',
};

export default function Logo({
  size = 'md',
  className,
}: {
  size?: LogoSize;
  className?: string;
}) {
  return (
    <img
      src={LOGO_URL}
      alt={APP_NAME}
      className={cn(SIZES[size], 'w-auto select-none', className)}
      draggable={false}
    />
  );
}
