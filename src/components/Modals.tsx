import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Check, Copy, Download, Link2Off, Upload, X } from 'lucide-react';
import type { PairingPhase } from '../hooks/useVoiceChat';
import type { ConnectedPeerInfo } from '../lib/types';
import {
  formatSixDigitCode,
  isValidChannelSlug,
  normalizeSixDigitCode,
  slugifyChannel,
  VALIDATION,
} from '../lib/validation';

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

function ModalShell({ title, onClose, children }: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto chat-scroll">{children}</div>
      </div>
    </div>
  );
}

interface NewChannelModalProps {
  onClose: () => void;
  onCreate: (name: string, topic: string) => void;
}

export function NewChannelModal({ onClose, onCreate }: NewChannelModalProps) {
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [error, setError] = useState<string | null>(null);

  const slugPreview = slugifyChannel(name);
  const slugValid = isValidChannelSlug(slugPreview);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!slugValid) {
      setError('Enter a name with at least 2 letters or numbers.');
      return;
    }
    setError(null);
    onCreate(name, topic);
    onClose();
  };

  return (
    <ModalShell title="Create channel" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="channel-name-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Channel name
          </label>
          <input
            id="channel-name-input"
            type="text"
            value={name}
            maxLength={VALIDATION.CHANNEL_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder="Design Hangout"
            autoFocus
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            URL hash: #room={slugPreview || 'your-channel'}
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="channel-topic-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Topic (optional)
          </label>
          <input
            id="channel-topic-input"
            type="text"
            value={topic}
            maxLength={VALIDATION.CHANNEL_TOPIC_MAX}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="What this channel is for"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!slugValid}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            Create channel
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface ProfileModalProps {
  currentName: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}

export function ProfileModal({ currentName, onClose, onSave }: ProfileModalProps) {
  const [name, setName] = useState(currentName);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Display name cannot be empty.');
      return;
    }
    await onSave(name);
    onClose();
  };

  return (
    <ModalShell title="Edit display name" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="display-name-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Display name
          </label>
          <input
            id="display-name-input"
            type="text"
            value={name}
            maxLength={VALIDATION.DISPLAY_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stored only on this device. No account is used.
          </p>
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            Save
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface PairDeviceModalProps {
  pairingCode: string;
  pairingPhase: PairingPhase;
  pairingMessage: string | null;
  connectedPeers: ConnectedPeerInfo[];
  onStartHost: (useCrossDeviceRelay: boolean) => Promise<string>;
  onJoinCode: (code: string, useCrossDeviceRelay: boolean) => Promise<void>;
  onCancelPairing: () => void;
  onDisconnectPeer: (peerId: string) => void;
  onClose: () => void;
}

export function PairDeviceModal({
  pairingCode,
  pairingPhase,
  pairingMessage,
  connectedPeers,
  onStartHost,
  onJoinCode,
  onCancelPairing,
  onDisconnectPeer,
  onClose,
}: PairDeviceModalProps) {
  const [tab, setTab] = useState<'host' | 'join'>('host');
  const [useCrossDevice, setUseCrossDevice] = useState(true);
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  const busy = pairingPhase === 'starting' || pairingPhase === 'connecting';

  const copyDigits = async () => {
    if (!pairingCode) return;
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard fallback
    }
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    void onJoinCode(codeInput, useCrossDevice);
  };

  const handleClose = () => {
    if (pairingPhase === 'waiting' || pairingPhase === 'starting' || pairingPhase === 'connecting') {
      onCancelPairing();
    }
    onClose();
  };

  return (
    <ModalShell title="Pair with a 6-digit code" onClose={handleClose}>
      <div className="space-y-4">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              onCancelPairing();
              setTab('host');
            }}
            className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === 'host'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Get a code
          </button>
          <button
            type="button"
            onClick={() => {
              onCancelPairing();
              setTab('join');
            }}
            className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === 'join'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Enter a code
          </button>
        </div>

        <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={useCrossDevice}
            onChange={(e) => {
              onCancelPairing();
              setUseCrossDevice(e.target.checked);
            }}
            className="mt-0.5 rounded accent-blue-600"
          />
          <span>
            Cross-device pairing (saves the full connection handshake temporarily under this 6-digit code—no login or long strings; deleted once direct WebRTC voice &amp; chat connect). Uncheck for same-device tabs only.
          </span>
        </label>

        {tab === 'host' ? (
          <div className="space-y-3">
            {pairingCode && pairingPhase !== 'idle' && pairingPhase !== 'error' ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-5 text-center space-y-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Share this 6-digit code
                </div>
                <div className="font-mono text-4xl font-semibold tracking-[0.18em] text-slate-900 dark:text-white tabular-nums">
                  {formatSixDigitCode(pairingCode)}
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void copyDigits()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy code'}
                  </button>
                  <button
                    type="button"
                    onClick={onCancelPairing}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void onStartHost(useCrossDevice).catch(() => {})}
                disabled={busy}
                className="w-full px-4 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {busy ? 'Creating code…' : 'Generate 6-digit code'}
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleJoinSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="pair-code-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Enter the 6-digit code from the other device
              </label>
              <input
                id="pair-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={codeInput}
                onChange={(e) => setCodeInput(normalizeSixDigitCode(e.target.value))}
                placeholder="123456"
                maxLength={6}
                autoFocus
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-center font-mono text-2xl font-semibold tracking-[0.25em] text-slate-900 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={busy || codeInput.length !== 6}
              className="w-full px-4 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </form>
        )}

        {pairingMessage && (
          <div
            className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
              pairingPhase === 'error'
                ? 'border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : pairingPhase === 'connected'
                  ? 'border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-medium'
                  : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300'
            }`}
          >
            {pairingMessage}
            {pairingPhase === 'error' && tab === 'join' && codeInput.length === 6 && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => void onJoinCode(codeInput, useCrossDevice)}
                  className="text-xs font-semibold underline hover:no-underline cursor-pointer"
                >
                  Retry connecting
                </button>
              </div>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Live connected peers ·{' '}
            <span className="font-mono tabular-nums">{connectedPeers.length}</span>
          </div>
          {connectedPeers.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-500">
              No devices are currently linked. Refreshing always clears live links.
            </p>
          ) : (
            <div className="space-y-2">
              {connectedPeers.map((peer) => (
                <div
                  key={peer.peerId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {peer.displayName}
                    </div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Connected
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDisconnectPeer(peer.peerId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer shrink-0"
                  >
                    <Link2Off className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

interface HostInfoModalProps {
  activeChannelId: string | null;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
  onClose: () => void;
}

export function HostInfoModal({
  activeChannelId,
  onExportBackup,
  onImportBackup,
  onClose,
}: HostInfoModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const shareUrl = activeChannelId
    ? `${window.location.origin}${window.location.pathname}#room=${activeChannelId}`
    : `${window.location.origin}${window.location.pathname}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard fallback
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await onImportBackup(file);
      setImportNote('Backup imported.');
    } catch (err) {
      setImportNote(err instanceof Error ? err.message : 'Invalid backup file.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <ModalShell title="Local storage & backup" onClose={onClose}>
      <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        <p>
          Channels and messages stay saved in this browser&apos;s local storage and sync across open tabs via BroadcastChannel. Refreshing the page intentionally disconnects live voice and paired peers so you never see stale links.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export chat backup (.json)
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
        </div>

        {importNote && <p className="text-xs text-blue-600 dark:text-blue-400">{importNote}</p>}

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-between gap-2">
          <span className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={() => void copyLink()}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Copied' : 'Copy link'}
          </button>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
