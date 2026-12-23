export const VALIDATION = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  SLUG_PATTERN: /^[a-z0-9][a-z0-9-]*$/,
  SLUG_MIN: 2,
  SLUG_MAX: 48,
  DISPLAY_NAME_MAX: 40,
  CHANNEL_NAME_MAX: 40,
  CHANNEL_TOPIC_MAX: 140,
  MESSAGE_TEXT_MAX: 2000,
  REPLY_PREVIEW_MAX: 120,
} as const;

export function sanitizeDisplayName(raw?: string | null): string {
  const cleaned = (raw ?? 'Guest').trim().replace(/\s+/g, ' ');
  return (cleaned || 'Guest').slice(0, VALIDATION.DISPLAY_NAME_MAX);
}

export function slugifyChannel(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, VALIDATION.SLUG_MAX);
}

export function isValidChannelSlug(slug: string): boolean {
  return (
    slug.length >= VALIDATION.SLUG_MIN &&
    slug.length <= VALIDATION.SLUG_MAX &&
    VALIDATION.SLUG_PATTERN.test(slug)
  );
}

export function sanitizeReplyPreview(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= VALIDATION.REPLY_PREVIEW_MAX) return compact;
  return `${compact.slice(0, VALIDATION.REPLY_PREVIEW_MAX - 1)}…`;
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const AVATAR_TONES = [
  'bg-blue-600 text-white',
  'bg-emerald-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-indigo-600 text-white',
  'bg-cyan-700 text-white',
  'bg-slate-700 text-white',
  'bg-teal-600 text-white',
];

export function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function encodeInviteCode(payload: object): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeInviteCode<T>(raw: string): T | null {
  try {
    const cleaned = raw.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export function generateLocalId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}
