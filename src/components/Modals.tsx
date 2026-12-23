import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Check, Copy, Download, Upload, X } from 'lucide-react';
import {
  isValidChannelSlug,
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
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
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
  onCreateInvite: (useOptionalStun: boolean) => Promise<string>;
  onAcceptInvite: (offerCode: string, useOptionalStun: boolean) => Promise<string>;
  onCompleteInvite: (answerCode: string) => Promise<string>;
  onClose: () => void;
}

export function PairDeviceModal({
  onCreateInvite,
  onAcceptInvite,
  onCompleteInvite,
  onClose,
}: PairDeviceModalProps) {
  const [tab, setTab] = useState<'host' | 'join'>('host');
  const [useStun, setUseStun] = useState(false);
  const [offerCode, setOfferCode] = useState('');
  const [answerInput, setAnswerInput] = useState('');
  const [joinOfferInput, setJoinOfferInput] = useState('');
  const [generatedAnswer, setGeneratedAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyCode = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard fallback
    }
  };

  const handleCreateOffer = async () => {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const code = await onCreateInvite(useStun);
      setOfferCode(code);
      setStatusMsg('Send this offer code to your peer, then paste their answer code below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invite code.');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async () => {
    if (!answerInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const peerName = await onCompleteInvite(answerInput);
      setStatusMsg(`Direct WebRTC voice and text link started with ${peerName}.`);
      setAnswerInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete connection.');
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async () => {
    if (!joinOfferInput.trim()) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const code = await onAcceptInvite(joinOfferInput, useStun);
      setGeneratedAnswer(code);
      setStatusMsg('Send this answer code back to your peer to finish connecting.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept invite code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Pair another device directly" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Connect two separate browsers directly over WebRTC for live microphone voice and synced text—no server required. Tabs on this same device already connect automatically.
        </p>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setTab('host');
              setError(null);
              setStatusMsg(null);
            }}
            className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === 'host'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            1. Create invite
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('join');
              setError(null);
              setStatusMsg(null);
            }}
            className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              tab === 'join'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            2. Join with invite
          </button>
        </div>

        <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={useStun}
            onChange={(e) => setUseStun(e.target.checked)}
            className="mt-0.5 rounded accent-blue-600"
          />
          <span>
            Optional: include public STUN helper for connecting across different home networks (off by default to keep zero external requests).
          </span>
        </label>

        {tab === 'host' ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void handleCreateOffer()}
              disabled={busy}
              className="w-full px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {busy ? 'Generating offer code…' : offerCode ? 'Regenerate offer code' : 'Generate offer code'}
            </button>

            {offerCode && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Your offer code</span>
                  <button
                    type="button"
                    onClick={() => void copyCode(offerCode)}
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <textarea
                  readOnly
                  value={offerCode}
                  rows={3}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all"
                />
              </div>
            )}

            {offerCode && (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Paste answer code from your peer
                </label>
                <textarea
                  value={answerInput}
                  onChange={(e) => setAnswerInput(e.target.value)}
                  rows={3}
                  placeholder="Paste the answer code here…"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 font-mono text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => void handleComplete()}
                  disabled={busy || !answerInput.trim()}
                  className="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  Complete connection
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Paste offer code from host
              </label>
              <textarea
                value={joinOfferInput}
                onChange={(e) => setJoinOfferInput(e.target.value)}
                rows={3}
                placeholder="Paste the offer code here…"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 font-mono text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleAccept()}
              disabled={busy || !joinOfferInput.trim()}
              className="w-full px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {busy ? 'Creating answer code…' : 'Create answer code'}
            </button>

            {generatedAnswer && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Send this answer code back</span>
                  <button
                    type="button"
                    onClick={() => void copyCode(generatedAnswer)}
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <textarea
                  readOnly
                  value={generatedAnswer}
                  rows={3}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all"
                />
              </div>
            )}
          </div>
        )}

        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
        {statusMsg && <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</p>}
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
    <ModalShell title="Self-contained storage & backup" onClose={onClose}>
      <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        <p>
          Openline runs completely inside this single HTML file with zero external services, databases, fonts, or sign-in providers. Channels and messages stay in this browser&apos;s local storage, sync live across open tabs via BroadcastChannel, and pair across devices using WebRTC invite codes.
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
