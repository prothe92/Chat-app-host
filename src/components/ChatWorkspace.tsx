import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Check,
  Copy,
  Globe,
  Hash,
  LogOut,
  Menu,
  Mic,
  MicOff,
  Moon,
  Pencil,
  PhoneCall,
  PhoneOff,
  Plus,
  Reply,
  Send,
  Smile,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useVoiceChat } from '../hooks/useVoiceChat';
import {
  createPublicChannel,
  createStarterChannels,
  editMessage,
  removeMessage,
  sendMessage,
} from '../lib/chatService';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  Channel,
  ChatMessage,
  ReplyTarget,
  UserPresenceStatus,
  UserProfile,
} from '../lib/types';
import { isValidChannelSlug, VALIDATION } from '../lib/validation';
import { Avatar } from './Avatar';
import { MessageContent } from './MessageContent';
import { HostInfoModal, NewChannelModal, ProfileModal } from './Modals';
import { VoiceStage } from './VoiceStage';

const QUICK_EMOJIS = [
  '👋', '👍', '😄', '🎉', '🔥', '❤️', '🙌', '🚀',
  '😂', '🤔', '👀', '✨', '💡', '🎧', '🎙️', '✅',
];

function parseHashRoom(): string | null {
  const hash = window.location.hash;
  const match = hash.match(/room=([a-z0-9][a-z0-9-]*)/i);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  return isValidChannelSlug(slug) ? slug : null;
}

function formatMessageTime(date: Date | null): string {
  if (!date) return 'Sending…';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(date: Date): string {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(date, today)) return 'Today';
  if (sameDay(date, yesterday)) return 'Yesterday';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

interface ChatWorkspaceProps {
  profile: UserProfile;
  authReady: boolean;
  emailVerified: boolean;
  darkMode: boolean;
  onToggleTheme: () => void;
  onUpdateDisplayName: (name: string) => Promise<void>;
  onPresenceChange: (status: UserPresenceStatus) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ChatWorkspace({
  profile,
  authReady,
  emailVerified,
  darkMode,
  onToggleTheme,
  onUpdateDisplayName,
  onPresenceChange,
  onSignOut,
}: ChatWorkspaceProps) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(() => parseHashRoom());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showHostInfo, setShowHostInfo] = useState(false);
  const [seedingStarters, setSeedingStarters] = useState(false);
  const [copiedRoomLink, setCopiedRoomLink] = useState(false);
  const [channelQuery, setChannelQuery] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const uid = profile.userId;

  const handleVoiceStateChange = useCallback(
    (inVoice: boolean) => {
      void onPresenceChange(inVoice ? 'in-voice' : 'online');
    },
    [onPresenceChange]
  );

  const voice = useVoiceChat({
    channelId: activeChannelId,
    profile,
    authReady,
    onVoiceStateChange: handleVoiceStateChange,
  });

  // Subscribe to public channels
  useEffect(() => {
    if (!authReady || !uid) return;
    const path = 'channels';
    const q = query(
      collection(db, path),
      where('isPublic', '==', true),
      limit(30)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Channel[] = [];
        snapshot.forEach((docSnap) => {
          list.push(docSnap.data() as Channel);
        });
        list.sort((a, b) => {
          if (a.channelId === 'general') return -1;
          if (b.channelId === 'general') return 1;
          return a.name.localeCompare(b.name);
        });
        setChannels(list);
        setChannelsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [authReady, uid]);

  // Keep active channel selected and synced with hash URL
  useEffect(() => {
    if (!channelsLoaded) return;
    if (channels.length === 0) {
      setActiveChannelId(null);
      return;
    }
    const exists = activeChannelId && channels.some((c) => c.channelId === activeChannelId);
    if (!exists) {
      const next = channels[0].channelId;
      setActiveChannelId(next);
      window.location.hash = `room=${next}`;
    }
  }, [channelsLoaded, channels, activeChannelId]);

  useEffect(() => {
    const onHashChange = () => {
      const room = parseHashRoom();
      if (room && channels.some((c) => c.channelId === room)) {
        setActiveChannelId(room);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [channels]);

  // Subscribe to live public messages for the active channel
  useEffect(() => {
    if (!authReady || !uid || !activeChannelId) {
      setMessages([]);
      setMessagesLoaded(false);
      return;
    }
    setMessagesLoaded(false);
    setEditingId(null);
    setReplyTarget(null);
    setSendError(null);

    const path = `channels/${activeChannelId}/messages`;
    const q = query(
      collection(db, 'channels', activeChannelId, 'messages'),
      where('channelId', '==', activeChannelId),
      where('isPublic', '==', true),
      orderBy('createdAt', 'desc'),
      limit(80)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const rows: ChatMessage[] = [];
        snapshot.forEach((docSnap) => {
          rows.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<ChatMessage, 'id'>),
          });
        });
        rows.reverse();
        setMessages(rows);
        setMessagesLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, uid, activeChannelId]);

  // Auto-scroll to newest message
  useEffect(() => {
    if (messagesLoaded) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, messagesLoaded, activeChannelId]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.channelId === activeChannelId) ?? null,
    [channels, activeChannelId]
  );

  const filteredChannels = useMemo(() => {
    const q = channelQuery.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.channelId.toLowerCase().includes(q) ||
        c.topic.toLowerCase().includes(q)
    );
  }, [channels, channelQuery]);

  // Recent unique speakers from loaded messages (real data only)
  const recentParticipants = useMemo(() => {
    const map = new Map<string, { id: string; name: string; photoURL: string }>();
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!map.has(m.senderId)) {
        map.set(m.senderId, {
          id: m.senderId,
          name: m.senderName,
          photoURL: m.senderPhoto,
        });
      }
    }
    return Array.from(map.values());
  }, [messages]);

  const activeVoiceChannel = useMemo(
    () => channels.find((c) => c.channelId === voice.activeVoiceChannelId) ?? null,
    [channels, voice.activeVoiceChannelId]
  );

  const selectChannel = (channelId: string) => {
    setActiveChannelId(channelId);
    window.location.hash = `room=${channelId}`;
    setMobileMenuOpen(false);
    setShowEmojiPicker(false);
  };

  const handleCreateStarterChannels = async () => {
    setSeedingStarters(true);
    try {
      await createStarterChannels(uid);
      window.location.hash = 'room=general';
      setActiveChannelId('general');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not create starter channels.');
    } finally {
      setSeedingStarters(false);
    }
  };

  const handleCreateChannel = async (name: string, topic: string) => {
    const slug = await createPublicChannel(uid, name, topic);
    selectChannel(slug);
  };

  const handleCopyRoomLink = async () => {
    if (!activeChannelId) return;
    const url = `${window.location.origin}${window.location.pathname}#room=${activeChannelId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRoomLink(true);
      window.setTimeout(() => setCopiedRoomLink(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!activeChannelId || !draft.trim() || sending) return;
    if (!emailVerified) {
      setSendError('Your Google account email must be verified to send messages.');
      return;
    }
    setSending(true);
    setSendError(null);
    const body = draft;
    const reply = replyTarget;
    setDraft('');
    setReplyTarget(null);
    setShowEmojiPicker(false);

    try {
      await sendMessage(activeChannelId, profile, body, reply);
      composerRef.current?.focus();
    } catch (err) {
      setDraft(body);
      setReplyTarget(reply);
      setSendError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const startEdit = (msg: ChatMessage) => {
    setEditingId(msg.id);
    setEditDraft(msg.text);
  };

  const saveEdit = async (messageId: string) => {
    if (!activeChannelId || !editDraft.trim()) return;
    try {
      await editMessage(activeChannelId, messageId, editDraft);
      setEditingId(null);
      setEditDraft('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to edit message.');
    }
  };

  const handleDelete = async (messageId: string) => {
    if (!activeChannelId) return;
    try {
      await removeMessage(activeChannelId, messageId);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to delete message.');
    }
  };

  const handleSignOutClick = async () => {
    if (voice.activeVoiceChannelId) {
      await voice.leaveVoice();
    }
    await onSignOut();
  };

  // Sidebar content reused for desktop rail and mobile drawer
  const sidebarBody = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          Openline
        </span>
        <button
          type="button"
          onClick={() => setShowNewChannel(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New
        </button>
      </div>

      {channels.length > 5 && (
        <div className="px-3 pt-3">
          <input
            type="search"
            value={channelQuery}
            onChange={(e) => setChannelQuery(e.target.value)}
            placeholder="Filter channels"
            aria-label="Filter public channels"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto chat-scroll px-2.5 py-3 space-y-1">
        <div className="px-2 pb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          Public channels
        </div>

        {!channelsLoaded ? (
          <div className="space-y-1.5 px-2">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-8 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : filteredChannels.length === 0 ? (
          <p className="px-2 py-2 text-xs text-slate-500 dark:text-slate-400">
            No matching channels.
          </p>
        ) : (
          filteredChannels.map((chan) => {
            const isActive = chan.channelId === activeChannelId;
            const inVoiceHere = voice.activeVoiceChannelId === chan.channelId;
            const speakerCount =
              chan.channelId === activeChannelId ? voice.voiceParticipants.length : 0;

            return (
              <button
                key={chan.channelId}
                type="button"
                onClick={() => selectChannel(chan.channelId)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Hash className="w-4 h-4 shrink-0 text-slate-400" />
                  <span className="truncate">{chan.name}</span>
                </span>
                {(speakerCount > 0 || inVoiceHere) && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-mono tabular-nums shrink-0 ${
                      inVoiceHere
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    {speakerCount > 0 ? speakerCount : ''}
                  </span>
                )}
              </button>
            );
          })
        )}

        <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800/80 px-2">
          <button
            type="button"
            onClick={() => {
              setShowHostInfo(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            Static hosting & voice info
          </button>
        </div>
      </div>

      {/* Persistent voice bar when user is connected in another room */}
      {voice.activeVoiceChannelId && voice.activeVoiceChannelId !== activeChannelId && (
        <div className="px-3 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/30 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (voice.activeVoiceChannelId) selectChannel(voice.activeVoiceChannelId);
            }}
            className="min-w-0 text-left cursor-pointer"
          >
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate">
              Voice active
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
              #{activeVoiceChannel?.name ?? voice.activeVoiceChannelId}
            </div>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={voice.toggleMute}
              className="p-1.5 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label={voice.isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {voice.isMuted ? <MicOff className="w-3.5 h-3.5 text-rose-600" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void voice.leaveVoice()}
              className="p-1.5 rounded-md hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 cursor-pointer"
              aria-label="Leave voice room"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Current user footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setShowProfileModal(true)}
          className="flex items-center gap-2.5 min-w-0 rounded-lg p-1 -m-1 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          title="Edit display name"
        >
          <Avatar
            seed={profile.userId}
            name={profile.displayName}
            photoURL={profile.photoURL}
            size="sm"
            speaking={voice.speakingIds.has(profile.userId)}
          />
          <div className="min-w-0 text-left">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile.displayName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {voice.activeVoiceChannelId ? 'In voice' : 'Online'}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => void handleSignOutClick()}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden md:block w-[260px] shrink-0 h-full">
        {sidebarBody}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Channels navigation"
        >
          <div className="w-[272px] max-w-[82vw] h-full shadow-2xl">{sidebarBody}</div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-slate-950/45"
            aria-label="Close channels menu"
          />
        </div>
      )}

      {/* Main chat + voice viewport */}
      <main className="flex-1 min-w-0 flex flex-col h-full bg-white dark:bg-slate-950">
        {/* Channel header */}
        <header className="h-14 px-4 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Open channels menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {activeChannel ? (
              <>
                <Hash className="w-4 h-4 text-slate-400 shrink-0" />
                <h1 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                  {activeChannel.name}
                </h1>
                {activeChannel.topic && (
                  <>
                    <span className="hidden lg:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <p className="hidden lg:block text-xs text-slate-500 dark:text-slate-400 truncate">
                      {activeChannel.topic}
                    </p>
                  </>
                )}
              </>
            ) : (
              <h1 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Public lobby
              </h1>
            )}
          </div>

          {activeChannel && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyRoomLink()}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Copy shareable room link"
              >
                {copiedRoomLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedRoomLink ? 'Copied' : 'Share'}
              </button>

              {voice.isInVoiceThisChannel ? (
                <button
                  type="button"
                  onClick={() => void voice.leaveVoice()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  Leave voice
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void voice.joinVoice()}
                  disabled={voice.isJoining}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  {voice.isJoining ? 'Joining…' : 'Join voice'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMembersPanel((v) => !v)}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  showMembersPanel
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                aria-label="Toggle participants panel"
              >
                <Users className="w-4 h-4" />
              </button>
            </div>
          )}
        </header>

        {/* Empty channels bootstrap state */}
        {channelsLoaded && channels.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md text-center space-y-4">
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Open your first public room
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                No public channels exist yet. Create the starter rooms (General, Voice Lounge, Tech Talk, and Random) or start with your own custom channel.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleCreateStarterChannels()}
                  disabled={seedingStarters}
                  className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  {seedingStarters ? 'Creating rooms…' : 'Create starter rooms'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewChannel(true)}
                  className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer"
                >
                  New custom channel
                </button>
              </div>
              {sendError && <p className="text-xs text-rose-600 dark:text-rose-400">{sendError}</p>}
            </div>
          </div>
        ) : activeChannel ? (
          <>
            {/* Live WebRTC Voice Stage */}
            <VoiceStage
              channelName={activeChannel.name}
              currentUid={uid}
              participants={voice.voiceParticipants}
              isInVoiceThisChannel={voice.isInVoiceThisChannel}
              isJoining={voice.isJoining}
              isMuted={voice.isMuted}
              isDeafened={voice.isDeafened}
              pushToTalk={voice.pushToTalk}
              pttActive={voice.pttActive}
              voiceError={voice.voiceError}
              speakingIds={voice.speakingIds}
              peerStatuses={voice.peerStatuses}
              peerVolumes={voice.peerVolumes}
              inputDevices={voice.inputDevices}
              selectedInputId={voice.selectedInputId}
              onJoin={() => void voice.joinVoice()}
              onLeave={() => void voice.leaveVoice()}
              onToggleMute={voice.toggleMute}
              onToggleDeafen={voice.toggleDeafen}
              onTogglePtt={() => voice.setPushToTalk((v) => !v)}
              onPeerVolumeChange={voice.setPeerVolume}
              onInputDeviceChange={(id) => void voice.switchInputDevice(id)}
              onDismissError={voice.clearVoiceError}
            />

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto chat-scroll px-4 sm:px-6 py-5">
              {!messagesLoaded ? (
                <div className="space-y-5 max-w-3xl">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="flex gap-3 animate-pulse">
                      <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
                      <div className="flex-1 space-y-2 pt-1">
                        <div className="h-3.5 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-4 w-3/4 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3 py-12">
                  <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-500 dark:text-slate-400">
                    <Hash className="w-5 h-5" />
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Welcome to #{activeChannel.name}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    {activeChannel.topic || 'Say hello with a message below, or start talking right away by joining the voice room.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5 max-w-4xl">
                  {messages.map((msg, idx) => {
                    const prev = idx > 0 ? messages[idx - 1] : null;
                    const createdDate = msg.createdAt?.toDate?.() ?? null;
                    const prevDate = prev?.createdAt?.toDate?.() ?? null;

                    const showDayDivider =
                      Boolean(createdDate) &&
                      (!prevDate ||
                        createdDate!.toDateString() !== prevDate.toDateString());

                    const isGrouped =
                      !showDayDivider &&
                      !msg.replyToId &&
                      prev !== null &&
                      prev.senderId === msg.senderId &&
                      createdDate !== null &&
                      prevDate !== null &&
                      createdDate.getTime() - prevDate.getTime() < 5 * 60 * 1000;

                    const isOwn = msg.senderId === uid;
                    const isEditing = editingId === msg.id;

                    return (
                      <div key={msg.id}>
                        {showDayDivider && createdDate && (
                          <div className="flex items-center gap-4 my-5">
                            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {formatDayLabel(createdDate)}
                            </span>
                            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                          </div>
                        )}

                        <article
                          className={`group relative flex gap-3 px-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900/60 transition-colors ${
                            isGrouped ? 'py-0.5' : 'pt-2.5 pb-1'
                          }`}
                        >
                          {isGrouped ? (
                            <div className="w-9 shrink-0 pt-1 text-right">
                              <span className="opacity-0 group-hover:opacity-100 text-[10px] font-mono tabular-nums text-slate-400 transition-opacity">
                                {createdDate
                                  ? createdDate.toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : ''}
                              </span>
                            </div>
                          ) : (
                            <div className="pt-0.5 shrink-0">
                              <Avatar
                                seed={msg.senderId}
                                name={msg.senderName}
                                photoURL={msg.senderPhoto}
                                size="md"
                                speaking={voice.speakingIds.has(msg.senderId)}
                              />
                            </div>
                          )}

                          <div className="flex-1 min-w-0">
                            {msg.replyToId && (
                              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-1 truncate">
                                <Reply className="w-3 h-3 shrink-0" />
                                <span className="font-medium text-slate-700 dark:text-slate-300 shrink-0">
                                  {msg.replySenderName}
                                </span>
                                <span className="truncate">{msg.replyPreview}</span>
                              </div>
                            )}

                            {!isGrouped && (
                              <div className="flex items-baseline gap-2 mb-0.5">
                                <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {msg.senderName}
                                </span>
                                <time className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                                  {formatMessageTime(createdDate)}
                                </time>
                                {msg.isEdited && (
                                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                    edited
                                  </span>
                                )}
                              </div>
                            )}

                            {isEditing ? (
                              <div className="space-y-2 pt-1">
                                <textarea
                                  value={editDraft}
                                  maxLength={VALIDATION.MESSAGE_TEXT_MAX}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      void saveEdit(msg.id);
                                    } else if (e.key === 'Escape') {
                                      setEditingId(null);
                                      setEditDraft('');
                                    }
                                  }}
                                  rows={2}
                                  autoFocus
                                  className="w-full rounded-lg border border-blue-400 dark:border-blue-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                                <div className="flex items-center gap-2 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => void saveEdit(msg.id)}
                                    className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingId(null);
                                      setEditDraft('');
                                    }}
                                    className="px-3 py-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <MessageContent text={msg.text} />
                            )}
                          </div>

                          {/* Hover action toolbar */}
                          {!isEditing && (
                            <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 absolute right-2 -top-2.5 flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm p-0.5 transition-opacity">
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTarget({
                                    id: msg.id,
                                    senderName: msg.senderName,
                                    preview: msg.text,
                                  });
                                  composerRef.current?.focus();
                                }}
                                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                                aria-label="Reply to message"
                                title="Reply"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                              {isOwn && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEdit(msg)}
                                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                                    aria-label="Edit message"
                                    title="Edit"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(msg.id)}
                                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                                    aria-label="Delete message"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </article>
                      </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>
              )}
            </div>

            {/* Message Composer */}
            <form
              onSubmit={handleSend}
              className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0"
            >
              {sendError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 mb-2">{sendError}</p>
              )}

              {replyTarget && (
                <div className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Reply className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium shrink-0">Replying to {replyTarget.senderName}:</span>
                    <span className="truncate text-slate-500 dark:text-slate-400">
                      {replyTarget.preview}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Cancel reply"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="relative flex items-end gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((v) => !v)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    aria-label="Insert emoji"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  {showEmojiPicker && (
                    <div className="absolute bottom-11 left-0 z-30 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 grid grid-cols-8 gap-1">
                      {QUICK_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            setDraft((prev) =>
                              `${prev}${emoji}`.slice(0, VALIDATION.MESSAGE_TEXT_MAX)
                            );
                            setShowEmojiPicker(false);
                            composerRef.current?.focus();
                          }}
                          className="w-6 h-6 flex items-center justify-center rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-base cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <textarea
                  ref={composerRef}
                  value={draft}
                  maxLength={VALIDATION.MESSAGE_TEXT_MAX}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  placeholder={`Message #${activeChannel.name}`}
                  rows={1}
                  className="flex-1 resize-none max-h-36 bg-transparent py-1.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none leading-relaxed"
                />

                {draft.length > 1600 && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 pb-2 shrink-0">
                    {VALIDATION.MESSAGE_TEXT_MAX - draft.length}
                  </span>
                )}

                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="inline-flex items-center justify-center p-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white transition-colors shrink-0 cursor-pointer"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">
                Enter to send · Shift+Enter for new line · Supports `code` and links
              </p>
            </form>
          </>
        ) : null}
      </main>

      {/* Optional right participants panel */}
      {showMembersPanel && activeChannel && (
        <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 h-full overflow-y-auto chat-scroll p-4 space-y-6">
          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              In voice ·{' '}
              <span className="font-mono tabular-nums">{voice.voiceParticipants.length}</span>
            </h2>
            {voice.voiceParticipants.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Nobody in voice yet.
              </p>
            ) : (
              <div className="space-y-2">
                {voice.voiceParticipants.map((p) => (
                  <div key={p.participantId} className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      seed={p.participantId}
                      name={p.displayName}
                      photoURL={p.photoURL}
                      size="xs"
                      speaking={voice.speakingIds.has(p.participantId)}
                    />
                    <span className="text-sm text-slate-800 dark:text-slate-200 truncate flex-1">
                      {p.displayName}
                    </span>
                    {p.isMuted && <MicOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Recent speakers ·{' '}
              <span className="font-mono tabular-nums">{recentParticipants.length}</span>
            </h2>
            {recentParticipants.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                No recent messages yet.
              </p>
            ) : (
              <div className="space-y-2">
                {recentParticipants.map((person) => (
                  <div key={person.id} className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      seed={person.id}
                      name={person.name}
                      photoURL={person.photoURL}
                      size="xs"
                    />
                    <span className="text-sm text-slate-700 dark:text-slate-300 truncate">
                      {person.name}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}

      {showNewChannel && (
        <NewChannelModal
          onClose={() => setShowNewChannel(false)}
          onCreate={handleCreateChannel}
        />
      )}

      {showProfileModal && (
        <ProfileModal
          currentName={profile.displayName}
          onClose={() => setShowProfileModal(false)}
          onSave={onUpdateDisplayName}
        />
      )}

      {showHostInfo && (
        <HostInfoModal
          activeChannelId={activeChannelId}
          onClose={() => setShowHostInfo(false)}
        />
      )}
    </div>
  );
}
