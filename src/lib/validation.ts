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

export function generateLocalId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function generateSixDigitCode(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return String(buf[0] % 1000000).padStart(6, '0');
  }
  return String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
}

export function normalizeSixDigitCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function formatSixDigitCode(code: string): string {
  const digits = normalizeSixDigitCode(code);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

// Fast deterministic hash for ephemeral 6-digit pairing relay topics (expires every 2 hours UTC)
export function derivePairingTopic(rawCode: string, hourBucketOffset = 0): string {
  const code = normalizeSixDigitCode(rawCode);
  const bucket = Math.floor(Date.now() / (2 * 60 * 60 * 1000)) + hourBucketOffset;
  const input = `openline-pair-v2:${code}:${bucket}`;
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex =
    ((h2 >>> 0).toString(16).padStart(8, '0')) +
    ((h1 >>> 0).toString(16).padStart(8, '0'));
  return `ol2_${hex}`;
}
