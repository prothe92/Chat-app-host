import { useState, type FormEvent, type ReactNode } from 'react';
import { Check, Copy, X } from 'lucide-react';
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
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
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
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

interface NewChannelModalProps {
  onClose: () => void;
  onCreate: (name: string, topic: string) => Promise<void>;
}

export function NewChannelModal({ onClose, onCreate }: NewChannelModalProps) {
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const slugPreview = slugifyChannel(name);
  const slugValid = isValidChannelSlug(slugPreview);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!slugValid) {
      setError('Enter a name with at least 2 letters or numbers.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onCreate(name, topic);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create channel.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title="Create public channel" onClose={onClose}>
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
            placeholder="What people should talk about here"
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
            disabled={submitting || !slugValid}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {submitting ? 'Creating…' : 'Create channel'}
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Display name cannot be empty.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save display name.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Edit display name" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="display-name-input"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Public nickname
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
            Shown on future messages and in live voice rooms. Your email is never shared publicly.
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
            disabled={saving || !name.trim()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface HostInfoModalProps {
  activeChannelId: string | null;
  onClose: () => void;
}

export function HostInfoModal({ activeChannelId, onClose }: HostInfoModalProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl = activeChannelId
    ? `${window.location.origin}${window.location.pathname}#room=${activeChannelId}`
    : `${window.location.origin}${window.location.pathname}`;

  const copyText = async (text: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      window.setTimeout(() => setFlag(false), 1800);
    } catch {
      // Ignore clipboard fallback
    }
  };

  return (
    <ModalShell title="Static hosting & WebRTC voice" onClose={onClose}>
      <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        <p>
          Openline builds into one self-contained <span className="font-mono text-xs">dist/index.html</span> file with all JavaScript and CSS inlined, plus hash room routing (<span className="font-mono text-xs">#room=slug</span>). Drop that single HTML file onto GitHub Pages, Netlify, Cloudflare Pages, or any static host without server-side routes.
        </p>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Build single-file HTML
            </span>
            <button
              type="button"
              onClick={() => void copyText('npm run build', setCopiedCmd)}
              className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? 'Copied' : 'Copy'}
            </button>
          </div>
          <code className="block font-mono text-xs text-slate-800 dark:text-slate-200">
            npm run build → dist/index.html
          </code>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
            How voice stays static-host compatible
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            When you join voice, your browser negotiates a direct peer-to-peer WebRTC audio connection with every other speaker using public STUN servers, exchanging setup signals through Firestore. No Node.js media or WebSocket server is required.
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-between gap-2">
          <span className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={() => void copyText(shareUrl, setCopiedLink)}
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
