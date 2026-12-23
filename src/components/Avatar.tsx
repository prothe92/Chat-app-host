import { useState } from 'react';
import { getAvatarTone, getInitials, sanitizePhotoUrl } from '../lib/validation';

interface AvatarProps {
  seed: string;
  name: string;
  photoURL?: string;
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
  photoURL,
  size = 'md',
  speaking = false,
  className = '',
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = sanitizePhotoUrl(photoURL);
  const showImage = Boolean(safeSrc) && !imgFailed;

  return (
    <div
      className={`relative rounded-full shrink-0 overflow-hidden flex items-center justify-center font-semibold select-none transition-shadow duration-150 ${SIZE_CLASSES[size]} ${
        showImage ? 'bg-slate-200 dark:bg-slate-800' : getAvatarTone(seed)
      } ${speaking ? 'speaking-active' : ''} ${className}`}
      aria-label={name}
    >
      {showImage ? (
        <img
          src={safeSrc}
          alt={name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
}
