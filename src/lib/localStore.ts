import { STARTER_CHANNELS, type Channel, type ChatMessage } from './types';

const CHANNELS_KEY = 'openline-local-channels-v1';
const MESSAGES_KEY = 'openline-local-messages-v1';
const MAX_MESSAGES_PER_CHANNEL = 300;

export function loadLocalChannels(): Channel[] {
  try {
    const raw = localStorage.getItem(CHANNELS_KEY);
    if (!raw) {
      localStorage.setItem(CHANNELS_KEY, JSON.stringify(STARTER_CHANNELS));
      return [...STARTER_CHANNELS];
    }
    const parsed = JSON.parse(raw) as Channel[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...STARTER_CHANNELS];
    }
    return parsed;
  } catch {
    return [...STARTER_CHANNELS];
  }
}

export function saveLocalChannels(channels: Channel[]): void {
  try {
    localStorage.setItem(CHANNELS_KEY, JSON.stringify(channels));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalMessages(): Record<string, ChatMessage[]> {
  try {
    const raw = localStorage.getItem(MESSAGES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ChatMessage[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalMessages(map: Record<string, ChatMessage[]>): void {
  try {
    const trimmed: Record<string, ChatMessage[]> = {};
    for (const [channelId, list] of Object.entries(map)) {
      trimmed[channelId] = list.slice(-MAX_MESSAGES_PER_CHANNEL);
    }
    localStorage.setItem(MESSAGES_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertChannel(channels: Channel[], incoming: Channel): Channel[] {
  const idx = channels.findIndex((c) => c.channelId === incoming.channelId);
  if (idx >= 0) return channels;
  const next = [...channels, incoming];
  next.sort((a, b) => {
    if (a.channelId === 'general') return -1;
    if (b.channelId === 'general') return 1;
    return a.name.localeCompare(b.name);
  });
  return next;
}

export function appendUniqueMessage(
  map: Record<string, ChatMessage[]>,
  message: ChatMessage
): Record<string, ChatMessage[]> {
  const list = map[message.channelId] ?? [];
  if (list.some((m) => m.id === message.id)) {
    return map;
  }
  const nextList = [...list, message]
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-MAX_MESSAGES_PER_CHANNEL);
  return { ...map, [message.channelId]: nextList };
}

export function buildBackupPayload(
  channels: Channel[],
  messagesByChannel: Record<string, ChatMessage[]>
): string {
  return JSON.stringify(
    {
      app: 'Openline',
      version: 1,
      exportedAt: new Date().toISOString(),
      channels,
      messagesByChannel,
    },
    null,
    2
  );
}

export function parseBackupPayload(
  raw: string
): { channels: Channel[]; messagesByChannel: Record<string, ChatMessage[]> } | null {
  try {
    const parsed = JSON.parse(raw) as {
      channels?: Channel[];
      messagesByChannel?: Record<string, ChatMessage[]>;
    };
    if (!Array.isArray(parsed.channels) || !parsed.messagesByChannel) return null;
    return {
      channels: parsed.channels,
      messagesByChannel: parsed.messagesByChannel,
    };
  } catch {
    return null;
  }
}
