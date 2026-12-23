import {
  AlertCircle,
  HeadphoneOff,
  Headphones,
  Link2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Volume2,
  X,
} from 'lucide-react';
import type { AudioDeviceOption } from '../hooks/useVoiceChat';
import type { PeerConnectionStatus, VoiceParticipant } from '../lib/types';
import { Avatar } from './Avatar';

interface VoiceStageProps {
  channelName: string;
  currentUid: string;
  participants: VoiceParticipant[];
  isInVoiceThisChannel: boolean;
  isJoining: boolean;
  isMuted: boolean;
  isDeafened: boolean;
  pushToTalk: boolean;
  pttActive: boolean;
  voiceError: string | null;
  peerNotice: string | null;
  speakingIds: Set<string>;
  peerStatuses: Record<string, PeerConnectionStatus>;
  peerVolumes: Record<string, number>;
  inputDevices: AudioDeviceOption[];
  selectedInputId: string;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onTogglePtt: () => void;
  onOpenPairModal: () => void;
  onPeerVolumeChange: (peerId: string, volume: number) => void;
  onInputDeviceChange: (deviceId: string) => void;
  onDismissError: () => void;
  onDismissNotice: () => void;
}

export function VoiceStage({
  channelName,
  currentUid,
  participants,
  isInVoiceThisChannel,
  isJoining,
  isMuted,
  isDeafened,
  pushToTalk,
  pttActive,
  voiceError,
  peerNotice,
  speakingIds,
  peerStatuses,
  peerVolumes,
  inputDevices,
  selectedInputId,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleDeafen,
  onTogglePtt,
  onOpenPairModal,
  onPeerVolumeChange,
  onInputDeviceChange,
  onDismissError,
  onDismissNotice,
}: VoiceStageProps) {
  const showStage =
    isInVoiceThisChannel || participants.length > 0 || Boolean(voiceError) || Boolean(peerNotice);
  if (!showStage) return null;

  return (
    <section
      aria-label="Live voice room"
      className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 px-4 sm:px-6 py-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
            {channelName} voice room
          </span>
          <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            {participants.length} {participants.length === 1 ? 'speaker' : 'speakers'}
          </span>
          <span className="text-slate-400 dark:text-slate-600 hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap shrink-0">
            Direct WebRTC audio
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenPairModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium px-3 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            Pair device
          </button>

          {!isInVoiceThisChannel && (
            <button
              type="button"
              onClick={onJoin}
              disabled={isJoining}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              {isJoining ? 'Connecting…' : 'Join voice'}
            </button>
          )}
        </div>
      </div>

      {voiceError && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{voiceError}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            className="p-0.5 text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 cursor-pointer"
            aria-label="Dismiss voice error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {peerNotice && !voiceError && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
          <span>{peerNotice}</span>
          <button
            type="button"
            onClick={onDismissNotice}
            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {participants.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {participants.map((p) => {
            const isSelf = p.participantId === currentUid;
            const isSpeaking = speakingIds.has(p.participantId);
            const connStatus = isSelf ? null : peerStatuses[p.participantId];
            const volume = peerVolumes[p.participantId] ?? 1;
            const mutedNow = isSelf ? isMuted || (pushToTalk && !pttActive) : p.isMuted;

            const statusLabel = isSelf
              ? isMuted
                ? 'Muted'
                : pushToTalk
                  ? pttActive
                    ? 'Talking'
                    : 'Hold Space'
                  : 'Live mic'
              : connStatus === 'connected'
                ? p.isMuted
                  ? 'Muted'
                  : isSpeaking
                    ? 'Speaking'
                    : 'Connected'
                : connStatus === 'failed' || connStatus === 'disconnected'
                  ? 'Disconnected'
                  : isInVoiceThisChannel
                    ? 'Connecting…'
                    : 'In tab';

            return (
              <div
                key={p.participantId}
                className={`rounded-xl border px-3 py-3 flex flex-col items-center gap-2 transition-colors ${
                  isSpeaking
                    ? 'border-emerald-500/60 bg-white dark:bg-slate-800/80'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <Avatar
                  seed={p.participantId}
                  name={p.displayName}
                  size="lg"
                  speaking={isSpeaking}
                />
                <div className="w-full text-center min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {p.displayName}
                    {isSelf ? ' (you)' : ''}
                  </div>
                  <div className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {mutedNow ? (
                      <MicOff className="w-3 h-3 text-rose-500 shrink-0" />
                    ) : p.isDeafened ? (
                      <HeadphoneOff className="w-3 h-3 text-amber-500 shrink-0" />
                    ) : null}
                    <span className="truncate">{statusLabel}</span>
                  </div>
                </div>

                {!isSelf && isInVoiceThisChannel && (
                  <div className="w-full flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <Volume2 className="w-3 h-3 text-slate-400 shrink-0" />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(volume * 100)}
                      onChange={(e) =>
                        onPeerVolumeChange(p.participantId, Number(e.target.value) / 100)
                      }
                      aria-label={`Volume for ${p.displayName}`}
                      className="w-full h-1 accent-blue-600 cursor-pointer"
                    />
                    <span className="text-[10px] font-mono tabular-nums text-slate-400 w-7 text-right">
                      {Math.round(volume * 100)}%
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {isInVoiceThisChannel && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isMuted
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {isMuted ? 'Unmute' : 'Mute'}
            </button>

            <button
              type="button"
              onClick={onToggleDeafen}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isDeafened
                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {isDeafened ? (
                <HeadphoneOff className="w-3.5 h-3.5" />
              ) : (
                <Headphones className="w-3.5 h-3.5" />
              )}
              {isDeafened ? 'Undeafen' : 'Deafen'}
            </button>

            <button
              type="button"
              onClick={onTogglePtt}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                pushToTalk
                  ? pttActive
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {pushToTalk ? (pttActive ? 'Transmitting' : 'Push-to-talk: Hold Space') : 'Open mic'}
            </button>

            {inputDevices.length > 0 && (
              <select
                value={selectedInputId}
                onChange={(e) => onInputDeviceChange(e.target.value)}
                aria-label="Microphone input device"
                className="max-w-[200px] truncate rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {inputDevices.map((d) => (
                  <option key={d.deviceId || d.label} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-rose-600 dark:hover:bg-rose-600 text-white dark:text-slate-900 dark:hover:text-white text-xs font-medium px-3.5 py-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            Leave voice
          </button>
        </div>
      )}
    </section>
  );
}
