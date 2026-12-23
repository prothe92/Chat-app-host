export type UserPresenceStatus = 'online' | 'in-voice';

export interface UserProfile {
  userId: string;
  displayName: string;
  status: UserPresenceStatus;
}

export interface Channel {
  channelId: string;
  name: string;
  topic: string;
  createdBy: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  senderName: string;
  text: string;
  replyToId: string;
  replySenderName: string;
  replyPreview: string;
  isEdited: boolean;
  createdAt: number;
  updatedAt: number;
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
  isMuted: boolean;
  isDeafened: boolean;
  joinedAt: number;
  lastSeenAt: number;
  transport: 'tab' | 'direct-peer';
}

export type PeerConnectionStatus = 'connecting' | 'connected' | 'failed';

export type SignalEnvelope =
  | { kind: 'channel:upsert'; channel: Channel }
  | { kind: 'message:create'; message: ChatMessage }
  | { kind: 'message:update'; channelId: string; id: string; text: string; updatedAt: number }
  | { kind: 'message:delete'; channelId: string; id: string }
  | { kind: 'voice:join'; participant: VoiceParticipant }
  | { kind: 'voice:update'; channelId: string; participantId: string; isMuted: boolean; isDeafened: boolean; lastSeenAt: number }
  | { kind: 'voice:leave'; channelId: string; participantId: string }
  | { kind: 'voice:ping'; fromUid: string; channelId: string }
  | {
      kind: 'rtc:signal';
      channelId: string;
      fromUid: string;
      toUid: string;
      signalType: 'offer' | 'answer' | 'candidate' | 'hangup';
      sdp?: string;
      candidate?: RTCIceCandidateInit;
    };

export interface ManualInvitePayload {
  v: 1;
  mode: 'offer' | 'answer';
  senderId: string;
  senderName: string;
  channelId: string;
  sdp: RTCSessionDescriptionInit;
}

export const STARTER_CHANNELS: Channel[] = [
  {
    channelId: 'general',
    name: 'General',
    topic: 'Public room synced across tabs and paired WebRTC peers.',
    createdBy: 'system',
    createdAt: 1,
  },
  {
    channelId: 'voice-lounge',
    name: 'Voice Lounge',
    topic: 'Drop in for direct microphone audio over WebRTC.',
    createdBy: 'system',
    createdAt: 2,
  },
  {
    channelId: 'tech-talk',
    name: 'Tech Talk',
    topic: 'HTML single-file builds, WebRTC, and local-first tools.',
    createdBy: 'system',
    createdAt: 3,
  },
  {
    channelId: 'random',
    name: 'Random',
    topic: 'Links, snippets, notes, and everyday chat.',
    createdBy: 'system',
    createdAt: 4,
  },
];
