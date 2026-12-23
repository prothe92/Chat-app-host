import { getAvatarTone, getInitials } from '../lib/validation';

interface AvatarProps {
  seed: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  speaking?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-12 h-12 text-sm',
};

export function Avatar({
  seed,
  name,
  size = 'md',
  speaking = false,
  className = '',
}: AvatarProps) {
  return (
    <div
      className={`relative rounded-full shrink-0 flex items-center justify-center font-semibold select-none transition-shadow duration-150 ${SIZE_CLASSES[size]} ${getAvatarTone(seed)} ${speaking ? 'speaking-active' : ''} ${className}`}
      aria-label={name}
    >
      <span>{getInitials(name)}</span>
    </div>
  );
}
