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
  HardDrive,
  Hash,
  Link2,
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
import { useLocalMesh } from '../hooks/useVoiceChat';
import {
  appendUniqueMessage,
  buildBackupPayload,
  loadLocalChannels,
  loadLocalMessages,
  parseBackupPayload,
  saveLocalChannels,
  saveLocalMessages,
  upsertChannel,
} from '../lib/localStore';
import type {
  Channel,
  ChatMessage,
  ReplyTarget,
  SignalEnvelope,
  UserPresenceStatus,
  UserProfile,
} from '../lib/types';
import {
  generateLocalId,
  isValidChannelSlug,
  sanitizeDisplayName,
  sanitizeReplyPreview,
  slugifyChannel,
  VALIDATION,
} from '../lib/validation';
import { Avatar } from './Avatar';
import { MessageContent } from './MessageContent';
import {
  HostInfoModal,
  NewChannelModal,
  PairDeviceModal,
  ProfileModal,
} from './Modals';
import { VoiceStage } from './VoiceStage';

const QUICK_EMOJIS = [
  '👋', '👍', '😄', '🎉', '🔥', '❤️', '🙌', '🚀',
  '😂', '🤔', '👀', '✨', '💡', '🎧', '🎙️', '✅',
];

function parseHashRoom(): string | null {
  const match = window.location.hash.match(/room=([a-z0-9][a-z0-9-]*)/i);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  return isValidChannelSlug(slug) ? slug : null;
}

function formatMessageTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(ms: number): string {
  const date = new Date(ms);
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
  darkMode: boolean;
  onToggleTheme: () => void;
  onUpdateDisplayName: (name: string) => Promise<void>;
  onPresenceChange: (status: UserPresenceStatus) => Promise<void>;
  onLeaveChat: () => Promise<void>;
}

export function ChatWorkspace({
  profile,
  darkMode,
  onToggleTheme,
  onUpdateDisplayName,
  onPresenceChange,
  onLeaveChat,
}: ChatWorkspaceProps) {
  const [channels, setChannels] = useState<Channel[]>(() => loadLocalChannels());
  const [messagesByChannel, setMessagesByChannel] = useState<Record<string, ChatMessage[]>>(() =>
    loadLocalMessages()
  );
  const [activeChannelId, setActiveChannelId] = useState<string>(() => {
    const hashRoom = parseHashRoom();
    const loaded = loadLocalChannels();
    if (hashRoom && loaded.some((c) => c.channelId === hashRoom)) return hashRoom;
    return loaded[0]?.channelId ?? 'general';
  });
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPairModal, setShowPairModal] = useState(false);
  const [showHostInfo, setShowHostInfo] = useState(false);
  const [channelQuery, setChannelQuery] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const uid = profile.userId;

  // Persist channels & messages locally whenever they change
  useEffect(() => {
    saveLocalChannels(channels);
  }, [channels]);

  useEffect(() => {
    saveLocalMessages(messagesByChannel);
  }, [messagesByChannel]);

  // Apply incoming messages & channel updates from BroadcastChannel or direct WebRTC DataChannels
  const handleIncomingEnvelope = useCallback((env: SignalEnvelope) => {
    if (env.kind === 'channel:upsert') {
      setChannels((prev) => upsertChannel(prev, env.channel));
    } else if (env.kind === 'message:create') {
      setMessagesByChannel((prev) => appendUniqueMessage(prev, env.message));
    } else if (env.kind === 'message:update') {
      setMessagesByChannel((prev) => {
        const list = prev[env.channelId];
        if (!list) return prev;
        return {
          ...prev,
          [env.channelId]: list.map((m) =>
            m.id === env.id ? { ...m, text: env.text, isEdited: true, updatedAt: env.updatedAt } : m
          ),
        };
      });
    } else if (env.kind === 'message:delete') {
      setMessagesByChannel((prev) => {
        const list = prev[env.channelId];
        if (!list) return prev;
        return {
          ...prev,
          [env.channelId]: list.filter((m) => m.id !== env.id),
        };
      });
    }
  }, []);

  const handleVoiceStateChange = useCallback(
    (inVoice: boolean) => {
      void onPresenceChange(inVoice ? 'in-voice' : 'online');
    },
    [onPresenceChange]
  );

  const mesh = useLocalMesh({
    channelId: activeChannelId,
    profile,
    onEnvelope: handleIncomingEnvelope,
    onVoiceStateChange: handleVoiceStateChange,
  });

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

  const activeChannel = useMemo(
    () => channels.find((c) => c.channelId === activeChannelId) ?? channels[0] ?? null,
    [channels, activeChannelId]
  );

  const messages = useMemo(
    () => (activeChannel ? messagesByChannel[activeChannel.channelId] ?? [] : []),
    [activeChannel, messagesByChannel]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeChannelId]);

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

  const recentParticipants = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!map.has(m.senderId)) {
        map.set(m.senderId, { id: m.senderId, name: m.senderName });
      }
    }
    return Array.from(map.values());
  }, [messages]);

  const activeVoiceChannel = useMemo(
    () => channels.find((c) => c.channelId === mesh.activeVoiceChannelId) ?? null,
    [channels, mesh.activeVoiceChannelId]
  );

  const selectChannel = (channelId: string) => {
    setActiveChannelId(channelId);
    window.location.hash = `room=${channelId}`;
    setEditingId(null);
    setReplyTarget(null);
    setMobileMenuOpen(false);
    setShowEmojiPicker(false);
  };

  const handleCreateChannel = (rawName: string, rawTopic: string) => {
    const name = rawName.trim().slice(0, VALIDATION.CHANNEL_NAME_MAX);
    const slug = slugifyChannel(name);
    if (!name || !isValidChannelSlug(slug)) return;
    const channel: Channel = {
      channelId: slug,
      name,
      topic: rawTopic.trim().slice(0, VALIDATION.CHANNEL_TOPIC_MAX),
      createdBy: uid,
      createdAt: Date.now(),
    };
    setChannels((prev) => upsertChannel(prev, channel));
    mesh.broadcastEnvelope({ kind: 'channel:upsert', channel });
    selectChannel(slug);
  };

  const handleSend = (e?: FormEvent) => {
    e?.preventDefault();
    if (!activeChannel || !draft.trim()) return;
    const now = Date.now();
    const message: ChatMessage = {
      id: generateLocalId('msg'),
      channelId: activeChannel.channelId,
      senderId: profile.userId,
      senderName: sanitizeDisplayName(profile.displayName),
      text: draft.trim().slice(0, VALIDATION.MESSAGE_TEXT_MAX),
      replyToId: replyTarget?.id ?? '',
      replySenderName: replyTarget ? sanitizeDisplayName(replyTarget.senderName) : '',
      replyPreview: replyTarget ? sanitizeReplyPreview(replyTarget.preview) : '',
      isEdited: false,
      createdAt: now,
      updatedAt: now,
    };
    setMessagesByChannel((prev) => appendUniqueMessage(prev, message));
    mesh.broadcastEnvelope({ kind: 'message:create', message });
    setDraft('');
    setReplyTarget(null);
    setShowEmojiPicker(false);
    composerRef.current?.focus();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const saveEdit = (messageId: string) => {
    if (!activeChannel || !editDraft.trim()) return;
    const text = editDraft.trim().slice(0, VALIDATION.MESSAGE_TEXT_MAX);
    const updatedAt = Date.now();
    setMessagesByChannel((prev) => {
      const list = prev[activeChannel.channelId] ?? [];
      return {
        ...prev,
        [activeChannel.channelId]: list.map((m) =>
          m.id === messageId ? { ...m, text, isEdited: true, updatedAt } : m
        ),
      };
    });
    mesh.broadcastEnvelope({
      kind: 'message:update',
      channelId: activeChannel.channelId,
      id: messageId,
      text,
      updatedAt,
    });
    setEditingId(null);
    setEditDraft('');
  };

  const handleDelete = (messageId: string) => {
    if (!activeChannel) return;
    setMessagesByChannel((prev) => {
      const list = prev[activeChannel.channelId] ?? [];
      return {
        ...prev,
        [activeChannel.channelId]: list.filter((m) => m.id !== messageId),
      };
    });
    mesh.broadcastEnvelope({
      kind: 'message:delete',
      channelId: activeChannel.channelId,
      id: messageId,
    });
  };

  const handleExportBackup = () => {
    const json = buildBackupPayload(channels, messagesByChannel);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openline-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    const raw = await file.text();
    const parsed = parseBackupPayload(raw);
    if (!parsed) throw new Error('Could not parse backup file.');
    setChannels((prev) => {
      let next = [...prev];
      parsed.channels.forEach((c) => {
        next = upsertChannel(next, c);
      });
      return next;
    });
    setMessagesByChannel((prev) => {
      let next = { ...prev };
      for (const list of Object.values(parsed.messagesByChannel)) {
        list.forEach((m) => {
          next = appendUniqueMessage(next, m);
        });
      }
      return next;
    });
  };

  const handleLeaveClick = async () => {
    if (mesh.activeVoiceChannelId) {
      await mesh.leaveVoice();
    }
    await onLeaveChat();
  };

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
            aria-label="Filter channels"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto chat-scroll px-2.5 py-3 space-y-1">
        <div className="px-2 pb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          Channels
        </div>

        {filteredChannels.map((chan) => {
          const isActive = chan.channelId === activeChannel?.channelId;
          const inVoiceHere = mesh.activeVoiceChannelId === chan.channelId;
          const speakerCount = mesh.allVoiceParticipants.filter(
            (p) => p.channelId === chan.channelId
          ).length;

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
        })}

        <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800/80 px-2 space-y-1">
          <button
            type="button"
            onClick={() => {
              setShowPairModal(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            Pair another device
            {mesh.connectedPeers.length > 0 && (
              <span className="ml-auto font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {mesh.connectedPeers.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowHostInfo(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5 shrink-0" />
            Local storage & backup
          </button>
        </div>
      </div>

      {mesh.activeVoiceChannelId && mesh.activeVoiceChannelId !== activeChannel?.channelId && (
        <div className="px-3 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/30 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (mesh.activeVoiceChannelId) selectChannel(mesh.activeVoiceChannelId);
            }}
            className="min-w-0 text-left cursor-pointer"
          >
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate">
              Voice active
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
              #{activeVoiceChannel?.name ?? mesh.activeVoiceChannelId}
            </div>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={mesh.toggleMute}
              className="p-1.5 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label={mesh.isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {mesh.isMuted ? <MicOff className="w-3.5 h-3.5 text-rose-600" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void mesh.leaveVoice()}
              className="p-1.5 rounded-md hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 cursor-pointer"
              aria-label="Leave voice room"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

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
            size="sm"
            speaking={mesh.speakingIds.has(profile.userId)}
          />
          <div className="min-w-0 text-left">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile.displayName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {mesh.activeVoiceChannelId ? 'In voice' : 'Local session'}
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
            onClick={() => void handleLeaveClick()}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
            aria-label="Change name or exit"
            title="Change name or exit"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <aside className="hidden md:block w-[260px] shrink-0 h-full">{sidebarBody}</aside>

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

      <main className="flex-1 min-w-0 flex flex-col h-full bg-white dark:bg-slate-950">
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
            {activeChannel && (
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
            )}
          </div>

          {activeChannel && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowPairModal(true)}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                Pair device
              </button>

              {mesh.isInVoiceThisChannel ? (
                <button
                  type="button"
                  onClick={() => void mesh.leaveVoice()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  Leave voice
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void mesh.joinVoice()}
                  disabled={mesh.isJoining}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  {mesh.isJoining ? 'Joining…' : 'Join voice'}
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

        {activeChannel && (
          <>
            <VoiceStage
              channelName={activeChannel.name}
              currentUid={uid}
              participants={mesh.voiceParticipants}
              isInVoiceThisChannel={mesh.isInVoiceThisChannel}
              isJoining={mesh.isJoining}
              isMuted={mesh.isMuted}
              isDeafened={mesh.isDeafened}
              pushToTalk={mesh.pushToTalk}
              pttActive={mesh.pttActive}
              voiceError={mesh.voiceError}
              peerNotice={mesh.peerNotice}
              speakingIds={mesh.speakingIds}
              peerStatuses={mesh.peerStatuses}
              peerVolumes={mesh.peerVolumes}
              inputDevices={mesh.inputDevices}
              selectedInputId={mesh.selectedInputId}
              onJoin={() => void mesh.joinVoice()}
              onLeave={() => void mesh.leaveVoice()}
              onToggleMute={mesh.toggleMute}
              onToggleDeafen={mesh.toggleDeafen}
              onTogglePtt={() => mesh.setPushToTalk((v) => !v)}
              onOpenPairModal={() => setShowPairModal(true)}
              onPeerVolumeChange={mesh.setPeerVolume}
              onInputDeviceChange={(id) => void mesh.switchInputDevice(id)}
              onDismissError={mesh.clearVoiceError}
              onDismissNotice={mesh.clearPeerNotice}
            />

            <div className="flex-1 overflow-y-auto chat-scroll px-4 sm:px-6 py-5">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3 py-12">
                  <div className="w-11 h-11 rounded-full bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-500 dark:text-slate-400">
                    <Hash className="w-5 h-5" />
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Welcome to #{activeChannel.name}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    {activeChannel.topic || 'Send a message below or join voice to talk.'}{' '}
                    Open this page in another tab to test live sync immediately, or click Pair device to connect another browser over WebRTC.
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5 max-w-4xl">
                  {messages.map((msg, idx) => {
                    const prev = idx > 0 ? messages[idx - 1] : null;
                    const showDayDivider =
                      !prev ||
                      new Date(msg.createdAt).toDateString() !==
                        new Date(prev.createdAt).toDateString();

                    const isGrouped =
                      !showDayDivider &&
                      !msg.replyToId &&
                      prev !== null &&
                      prev.senderId === msg.senderId &&
                      msg.createdAt - prev.createdAt < 5 * 60 * 1000;

                    const isOwn = msg.senderId === uid;
                    const isEditing = editingId === msg.id;

                    return (
                      <div key={msg.id}>
                        {showDayDivider && (
                          <div className="flex items-center gap-4 my-5">
                            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {formatDayLabel(msg.createdAt)}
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
                                {formatMessageTime(msg.createdAt)}
                              </span>
                            </div>
                          ) : (
                            <div className="pt-0.5 shrink-0">
                              <Avatar
                                seed={msg.senderId}
                                name={msg.senderName}
                                size="md"
                                speaking={mesh.speakingIds.has(msg.senderId)}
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
                                  {formatMessageTime(msg.createdAt)}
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
                                      saveEdit(msg.id);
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
                                    onClick={() => saveEdit(msg.id)}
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
                                    onClick={() => {
                                      setEditingId(msg.id);
                                      setEditDraft(msg.text);
                                    }}
                                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                                    aria-label="Edit message"
                                    title="Edit"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(msg.id)}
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

            <form
              onSubmit={handleSend}
              className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0"
            >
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
                  disabled={!draft.trim()}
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
        )}
      </main>

      {showMembersPanel && activeChannel && (
        <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 h-full overflow-y-auto chat-scroll p-4 space-y-6">
          <div className="space-y-2.5">
            <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              In voice ·{' '}
              <span className="font-mono tabular-nums">{mesh.voiceParticipants.length}</span>
            </h2>
            {mesh.voiceParticipants.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">Nobody in voice yet.</p>
            ) : (
              <div className="space-y-2">
                {mesh.voiceParticipants.map((p) => (
                  <div key={p.participantId} className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      seed={p.participantId}
                      name={p.displayName}
                      size="xs"
                      speaking={mesh.speakingIds.has(p.participantId)}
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
              <p className="text-xs text-slate-400 dark:text-slate-500">No recent messages yet.</p>
            ) : (
              <div className="space-y-2">
                {recentParticipants.map((person) => (
                  <div key={person.id} className="flex items-center gap-2.5 min-w-0">
                    <Avatar seed={person.id} name={person.name} size="xs" />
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

      {showPairModal && (
        <PairDeviceModal
          pairingCode={mesh.pairingCode}
          pairingPhase={mesh.pairingPhase}
          pairingMessage={mesh.pairingMessage}
          connectedPeers={mesh.connectedPeers}
          onStartHost={mesh.startSixDigitHost}
          onJoinCode={mesh.joinWithSixDigitCode}
          onCancelPairing={mesh.cancelPairing}
          onDisconnectPeer={mesh.disconnectPeer}
          onClose={() => setShowPairModal(false)}
        />
      )}

      {showHostInfo && (
        <HostInfoModal
          activeChannelId={activeChannel?.channelId ?? null}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onClose={() => setShowHostInfo(false)}
        />
      )}
    </div>
  );
}
