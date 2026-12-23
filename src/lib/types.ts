import type { Timestamp } from 'firebase/firestore';

export type UserPresenceStatus = 'online' | 'away' | 'in-voice';

export interface UserProfile {
  userId: string;
  displayName: string;
  photoURL: string;
  status: UserPresenceStatus;
  updatedAt?: Timestamp | null;
}

export interface Channel {
  channelId: string;
  name: string;
  topic: string;
  createdBy: string;
  isPublic: boolean;
  createdAt?: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  text: string;
  replyToId: string;
  replySenderName: string;
  replyPreview: string;
  isPublic: boolean;
  isEdited: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ReplyTarget {
  id: string;
  senderName: string;
  preview: string;
}

export interface VoiceParticipant {
  participantId: string;
  channelId: string;
  displayName: string;
  photoURL: string;
  isMuted: boolean;
  isDeafened: boolean;
  isActive: boolean;
  joinedAt?: Timestamp | null;
  lastSeenAt?: Timestamp | null;
}

export type VoiceSignalType = 'offer' | 'answer' | 'candidate' | 'hangup';

export interface VoiceSignal {
  id: string;
  channelId: string;
  fromUid: string;
  toUid: string;
  type: VoiceSignalType;
  sdp: string;
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
  createdAt?: Timestamp | null;
}

export type PeerConnectionStatus = 'connecting' | 'connected' | 'failed';

export interface StarterChannelDef {
  channelId: string;
  name: string;
  topic: string;
}

export const STARTER_CHANNELS: StarterChannelDef[] = [
  {
    channelId: 'general',
    name: 'General',
    topic: 'Public lobby for everyday chat and quick voice drop-ins.',
  },
  {
    channelId: 'voice-lounge',
    name: 'Voice Lounge',
    topic: 'Open live audio room for hangouts, Q&A, and group calls.',
  },
  {
    channelId: 'tech-talk',
    name: 'Tech Talk',
    topic: 'Web dev, static hosting, WebRTC, and open-source tools.',
  },
  {
    channelId: 'random',
    name: 'Random',
    topic: 'Music, links, side projects, and off-topic conversation.',
  },
];
