import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, OperationType } from '../lib/firebase';
import type {
  ConnectedPeerInfo,
  PairingRelayMessage,
  PeerConnectionStatus,
  SignalEnvelope,
  UserProfile,
  VoiceParticipant,
} from '../lib/types';
import {
  formatSixDigitCode,
  generateSixDigitCode,
  normalizeSixDigitCode,
  sanitizeDisplayName,
} from '../lib/validation';

const BROADCAST_CHANNEL_NAME = 'openline-self-contained-v2';
const SPEAKING_THRESHOLD = 0.035;
const TAB_HEARTBEAT_MS = 5000;
const TAB_STALE_MS = 14000;
const DC_PING_INTERVAL_MS = 4000;
const DC_TIMEOUT_MS = 11000;
const PAIR_CONNECT_TIMEOUT_MS = 15000;
const ICE_DISCONNECT_GRACE_MS = 4000;
const MAX_SDP_LEN = 32000;
const MAX_CANDIDATE_LEN = 4000;
const MAX_MID_LEN = 64;

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

export type PairingPhase =
  | 'idle'
  | 'starting'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'error';

interface UseLocalMeshArgs {
  channelId: string | null;
  profile: UserProfile | null;
  onEnvelope: (env: SignalEnvelope) => void;
  onVoiceStateChange?: (inVoice: boolean) => void;
}

function buildRtcConfig(useCrossDeviceNetwork: boolean): RTCConfiguration {
  if (!useCrossDeviceNetwork) {
    return { iceServers: [] };
  }
  return {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  };
}

function logFirestoreIssue(error: unknown, operationType: OperationType, path: string, peerId?: string | null) {
  console.error(
    'Firestore Error: ',
    JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      operationType,
      path,
      authInfo: { userId: peerId ?? null, isAnonymous: true, providerInfo: [] },
    })
  );
}

function serializeCandidate(code: string, fromUid: string, role: 'host' | 'joiner', cand: RTCIceCandidate) {
  const json = cand.toJSON();
  const candidateStr = (json.candidate ?? '').slice(0, MAX_CANDIDATE_LEN);
  if (!candidateStr) return null;
  const rawIdx = typeof json.sdpMLineIndex === 'number' ? json.sdpMLineIndex : -1;
  const sdpMLineIndex = rawIdx >= -1 && rawIdx <= 32 ? rawIdx : -1;
  return {
    code,
    fromUid,
    role,
    candidate: candidateStr,
    sdpMid: (json.sdpMid ?? '').slice(0, MAX_MID_LEN),
    sdpMLineIndex,
    createdAt: serverTimestamp(),
  };
}

async function cleanupPairingRoom(code: string): Promise<void> {
  if (code.length !== 6) return;
  try {
    const candsRef = collection(db, 'pairings', code, 'candidates');
    const snap = await getDocs(query(candsRef, where('code', '==', code), limit(100)));
    await Promise.allSettled(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch {
    // Ignore best-effort cleanup errors
  }
  try {
    await deleteDoc(doc(db, 'pairings', code));
  } catch {
    // Ignore best-effort cleanup errors
  }
}

export function useLocalMesh({
  channelId,
  profile,
  onEnvelope,
  onVoiceStateChange,
}: UseLocalMeshArgs) {
  const [voiceParticipants, setVoiceParticipants] = useState<VoiceParticipant[]>([]);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [pushToTalk, setPushToTalk] = useState(false);
  const [pttActive, setPttActive] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [peerNotice, setPeerNotice] = useState<string | null>(null);
  const [speakingIds, setSpeakingIds] = useState<Set<string>>(new Set());
  const [peerStatuses, setPeerStatuses] = useState<Record<string, PeerConnectionStatus>>({});
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [inputDevices, setInputDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('');
  const [connectedPeers, setConnectedPeers] = useState<ConnectedPeerInfo[]>([]);

  // 6-digit pairing state
  const [pairingCode, setPairingCode] = useState<string>('');
  const [pairingPhase, setPairingPhase] = useState<PairingPhase>('idle');
  const [pairingMessage, setPairingMessage] = useState<string | null>(null);

  const uid = profile?.userId ?? null;
  const isInVoiceThisChannel =
    activeVoiceChannelId !== null && activeVoiceChannelId === channelId;

  const bcRef = useRef<BroadcastChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const dataChannelsRef = useRef<Map<string, RTCDataChannel>>(new Map());
  const dcLastSeenRef = useRef<Map<string, number>>(new Map());
  const peerNamesRef = useRef<Map<string, { name: string; channelId: string; transport: 'tab' | 'direct-peer' }>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, AnalyserNode>>(new Map());
  const analyserSourcesRef = useRef<Map<string, MediaStreamAudioSourceNode>>(new Map());
  const rafRef = useRef<number | null>(null);

  // Active 6-digit pairing refs
  const pairBcRef = useRef<BroadcastChannel | null>(null);
  const pairUnsubRef = useRef<Unsubscribe | null>(null);
  const pairCandUnsubRef = useRef<Unsubscribe | null>(null);
  const pairTimeoutRef = useRef<number | null>(null);
  const pairCodeRef = useRef<string>('');
  const pairRoleRef = useRef<'host' | 'joiner' | null>(null);
  const pairActiveRef = useRef<boolean>(false);
  const pairIsFirestoreRef = useRef<boolean>(false);
  const pairSeenCandIdsRef = useRef<Set<string>>(new Set());
  const pairPcRef = useRef<RTCPeerConnection | null>(null);
  const pairRemoteUidRef = useRef<string | null>(null);
  const pairHandledOfferRef = useRef<boolean>(false);
  const pairHandledAnswerRef = useRef<boolean>(false);
  const pairPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());

  const onEnvelopeRef = useRef(onEnvelope);
  const profileRef = useRef(profile);
  const activeChannelRef = useRef(activeVoiceChannelId);
  const isMutedRef = useRef(isMuted);
  const isDeafenedRef = useRef(isDeafened);
  const pttRef = useRef(pushToTalk);
  const pttActiveRef = useRef(pttActive);
  const peerVolumesRef = useRef(peerVolumes);
  const knownPeersRef = useRef<Set<string>>(new Set());

  onEnvelopeRef.current = onEnvelope;
  profileRef.current = profile;
  activeChannelRef.current = activeVoiceChannelId;
  isMutedRef.current = isMuted;
  isDeafenedRef.current = isDeafened;
  pttRef.current = pushToTalk;
  pttActiveRef.current = pttActive;
  peerVolumesRef.current = peerVolumes;

  const rebuildConnectedPeerList = useCallback(() => {
    const list: ConnectedPeerInfo[] = [];
    dataChannelsRef.current.forEach((dc, peerId) => {
      if (dc.readyState === 'open' && !peerId.startsWith('pending_')) {
        const meta = peerNamesRef.current.get(peerId);
        list.push({
          peerId,
          displayName: meta?.name ?? 'Peer',
          channelId: meta?.channelId ?? activeChannelRef.current ?? 'general',
          transport: meta?.transport ?? 'direct-peer',
          status: 'connected',
        });
      }
    });
    setConnectedPeers(list);
  }, []);

  const broadcastEnvelope = useCallback((env: SignalEnvelope) => {
    try {
      bcRef.current?.postMessage(env);
    } catch {
      // Ignore closed channel
    }
    const serialized = JSON.stringify(env);
    dataChannelsRef.current.forEach((dc) => {
      if (dc.readyState === 'open') {
        try {
          dc.send(serialized);
        } catch {
          // Ignore send failure
        }
      }
    });
  }, []);

  const applyMicTrackState = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const transmit = pttRef.current
      ? pttActiveRef.current && !isMutedRef.current
      : !isMutedRef.current;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = transmit;
    });
  }, []);

  useEffect(() => {
    applyMicTrackState();
  }, [isMuted, pushToTalk, pttActive, applyMicTrackState]);

  useEffect(() => {
    remoteAudiosRef.current.forEach((audioEl, peerId) => {
      audioEl.muted = isDeafened;
      const vol = peerVolumes[peerId];
      audioEl.volume = typeof vol === 'number' ? Math.max(0, Math.min(1, vol)) : 1;
    });
  }, [isDeafened, peerVolumes]);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setInputDevices(
        devices
          .filter((d) => d.kind === 'audioinput')
          .map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label || `Microphone ${idx + 1}`,
          }))
      );
    } catch {
      // Ignore
    }
  }, []);

  const attachAnalyser = useCallback((id: string, stream: MediaStream) => {
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const prevSource = analyserSourcesRef.current.get(id);
      if (prevSource) prevSource.disconnect();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);
      analyserSourcesRef.current.set(id, source);
      analysersRef.current.set(id, analyser);
    } catch {
      // Optional visualiser
    }
  }, []);

  const detachAnalyser = useCallback((id: string) => {
    const source = analyserSourcesRef.current.get(id);
    if (source) {
      try {
        source.disconnect();
      } catch {
        // Ignore
      }
      analyserSourcesRef.current.delete(id);
    }
    analysersRef.current.delete(id);
  }, []);

  // Voice activity animation loop
  useEffect(() => {
    if (!activeVoiceChannelId) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setSpeakingIds(new Set());
      return;
    }
    const buf = new Uint8Array(128);
    let lastEmit = 0;

    const tick = (now: number) => {
      if (now - lastEmit > 90) {
        lastEmit = now;
        const next = new Set<string>();
        analysersRef.current.forEach((analyser, id) => {
          if (id === uid) {
            const canSpeak = pttRef.current
              ? pttActiveRef.current && !isMutedRef.current
              : !isMutedRef.current;
            if (!canSpeak) return;
          }
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i += 1) {
            const v = (buf[i] - 128) / 128;
            sumSq += v * v;
          }
          if (Math.sqrt(sumSq / buf.length) > SPEAKING_THRESHOLD) {
            next.add(id);
          }
        });
        setSpeakingIds((prev) => {
          if (prev.size === next.size) {
            let same = true;
            prev.forEach((id) => {
              if (!next.has(id)) same = false;
            });
            if (same) return prev;
          }
          return next;
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [activeVoiceChannelId, uid]);

  const clearPairTimeout = useCallback(() => {
    if (pairTimeoutRef.current !== null) {
      window.clearTimeout(pairTimeoutRef.current);
      pairTimeoutRef.current = null;
    }
  }, []);

  const closePairingTransport = useCallback(() => {
    pairActiveRef.current = false;
    clearPairTimeout();
    if (pairUnsubRef.current) {
      pairUnsubRef.current();
      pairUnsubRef.current = null;
    }
    if (pairCandUnsubRef.current) {
      pairCandUnsubRef.current();
      pairCandUnsubRef.current = null;
    }
    if (pairBcRef.current) {
      pairBcRef.current.close();
      pairBcRef.current = null;
    }
    pairSeenCandIdsRef.current.clear();
  }, [clearPairTimeout]);

  const cancelPairing = useCallback(() => {
    const prevCode = pairCodeRef.current;
    const prevRole = pairRoleRef.current;
    const wasFirestore = pairIsFirestoreRef.current;
    closePairingTransport();
    if (wasFirestore && prevRole === 'host' && prevCode.length === 6) {
      void cleanupPairingRoom(prevCode);
    }
    if (pairPcRef.current) {
      const pc = pairPcRef.current;
      pairPcRef.current = null;
      if (pc.connectionState !== 'connected') {
        try {
          pc.close();
        } catch {
          // Ignore
        }
      }
    }
    pairCodeRef.current = '';
    pairRoleRef.current = null;
    pairIsFirestoreRef.current = false;
    pairRemoteUidRef.current = null;
    pairHandledOfferRef.current = false;
    pairHandledAnswerRef.current = false;
    pairPendingIceRef.current = [];
    setPairingPhase('idle');
    setPairingCode('');
    setPairingMessage(null);
  }, [closePairingTransport]);

  const removeParticipant = useCallback((participantId: string) => {
    setVoiceParticipants((prev) => prev.filter((item) => item.participantId !== participantId));
  }, []);

  const upsertParticipant = useCallback((p: VoiceParticipant) => {
    setVoiceParticipants((prev) => {
      const idx = prev.findIndex((item) => item.participantId === p.participantId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...p };
        return next;
      }
      return [...prev, p];
    });
  }, []);

  const closePeer = useCallback(
    (peerId: string, notifyDisconnect = false) => {
      const graceTimer = disconnectTimersRef.current.get(peerId);
      if (graceTimer !== undefined) {
        window.clearTimeout(graceTimer);
        disconnectTimersRef.current.delete(peerId);
      }
      const meta = peerNamesRef.current.get(peerId);
      const dc = dataChannelsRef.current.get(peerId);
      if (dc) {
        dc.onopen = null;
        dc.onclose = null;
        dc.onmessage = null;
        try {
          dc.close();
        } catch {
          // Ignore
        }
        dataChannelsRef.current.delete(peerId);
      }
      dcLastSeenRef.current.delete(peerId);

      const pc = peersRef.current.get(peerId);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.ondatachannel = null;
        try {
          pc.close();
        } catch {
          // Ignore
        }
        peersRef.current.delete(peerId);
      }
      pendingIceRef.current.delete(peerId);

      const audioEl = remoteAudiosRef.current.get(peerId);
      if (audioEl) {
        audioEl.pause();
        audioEl.srcObject = null;
        audioEl.remove();
        remoteAudiosRef.current.delete(peerId);
      }
      detachAnalyser(peerId);
      knownPeersRef.current.delete(peerId);
      peerNamesRef.current.delete(peerId);
      removeParticipant(peerId);
      setPeerStatuses((prev) => {
        if (!(peerId in prev)) return prev;
        const copy = { ...prev };
        delete copy[peerId];
        return copy;
      });
      rebuildConnectedPeerList();

      if (notifyDisconnect && meta?.name) {
        setPeerNotice(`${meta.name} disconnected.`);
      }
    },
    [detachAnalyser, rebuildConnectedPeerList, removeParticipant]
  );

  const wireRemoteAudio = useCallback(
    (remoteId: string, stream: MediaStream) => {
      let audioEl = remoteAudiosRef.current.get(remoteId);
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        audioEl.style.display = 'none';
        document.body.appendChild(audioEl);
        remoteAudiosRef.current.set(remoteId, audioEl);
      }
      audioEl.srcObject = stream;
      audioEl.muted = isDeafenedRef.current;
      const vol = peerVolumesRef.current[remoteId];
      audioEl.volume = typeof vol === 'number' ? Math.max(0, Math.min(1, vol)) : 1;
      void audioEl.play().catch(() => {});
      attachAnalyser(remoteId, stream);
    },
    [attachAnalyser]
  );

  const wireDataChannel = useCallback(
    (
      remoteId: string,
      dc: RTCDataChannel,
      meta?: { name: string; channelId: string; transport: 'tab' | 'direct-peer' }
    ) => {
      if (meta) peerNamesRef.current.set(remoteId, meta);
      dataChannelsRef.current.set(remoteId, dc);
      dcLastSeenRef.current.set(remoteId, Date.now());

      dc.onopen = () => {
        dcLastSeenRef.current.set(remoteId, Date.now());
        const me = profileRef.current;
        const chan = meta?.channelId ?? activeChannelRef.current ?? 'general';
        if (me) {
          try {
            dc.send(
              JSON.stringify({
                kind: 'dc:ping',
                fromUid: me.userId,
                displayName: sanitizeDisplayName(me.displayName),
                channelId: chan,
                ts: Date.now(),
              } satisfies SignalEnvelope)
            );
            dc.send(
              JSON.stringify({
                kind: 'voice:join',
                participant: {
                  participantId: me.userId,
                  channelId: chan,
                  displayName: sanitizeDisplayName(me.displayName),
                  isMuted: isMutedRef.current,
                  isDeafened: isDeafenedRef.current,
                  joinedAt: Date.now(),
                  lastSeenAt: Date.now(),
                  transport: 'direct-peer',
                },
              } satisfies SignalEnvelope)
            );
          } catch {
            // Ignore
          }
        }
        const finishedCode = pairCodeRef.current;
        const finishedFirestore = pairIsFirestoreRef.current;
        closePairingTransport();
        if (finishedFirestore && finishedCode.length === 6) {
          pairCodeRef.current = '';
          pairIsFirestoreRef.current = false;
          pairRoleRef.current = null;
          void cleanupPairingRoom(finishedCode);
        }
        setPairingPhase('connected');
        const name = peerNamesRef.current.get(remoteId)?.name ?? 'peer';
        setPairingMessage(`Connected directly to ${name}. Voice and chat now stream peer-to-peer.`);
        setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connected' }));
        setPeerNotice(null);
        rebuildConnectedPeerList();
      };

      dc.onclose = () => {
        closePeer(remoteId, true);
      };

      dc.onerror = () => {
        closePeer(remoteId, true);
      };

      dc.onmessage = (event) => {
        dcLastSeenRef.current.set(remoteId, Date.now());
        try {
          const env = JSON.parse(String(event.data)) as SignalEnvelope;
          handleIncomingRef.current(env, 'direct-peer', remoteId);
        } catch {
          // Ignore malformed packet
        }
      };
    },
    [closePairingTransport, closePeer, rebuildConnectedPeerList]
  );

  const attachPeerLifecycle = useCallback(
    (pc: RTCPeerConnection, remoteId: string) => {
      const clearGrace = () => {
        const timer = disconnectTimersRef.current.get(remoteId);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          disconnectTimersRef.current.delete(remoteId);
        }
      };

      const handleState = (state: string) => {
        if (state === 'connected' || state === 'completed') {
          clearGrace();
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connected' }));
          rebuildConnectedPeerList();
        } else if (state === 'failed' || state === 'closed') {
          clearGrace();
          closePeer(remoteId, state !== 'closed');
        } else if (state === 'disconnected') {
          if (!disconnectTimersRef.current.has(remoteId)) {
            const timer = window.setTimeout(() => {
              disconnectTimersRef.current.delete(remoteId);
              if (
                pc.connectionState === 'disconnected' ||
                pc.iceConnectionState === 'disconnected' ||
                pc.connectionState === 'failed' ||
                pc.iceConnectionState === 'failed'
              ) {
                closePeer(remoteId, true);
              }
            }, ICE_DISCONNECT_GRACE_MS);
            disconnectTimersRef.current.set(remoteId, timer);
          }
        } else if (state === 'connecting' || state === 'new' || state === 'checking') {
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connecting' }));
        }
      };

      pc.onconnectionstatechange = () => handleState(pc.connectionState);
      pc.oniceconnectionstatechange = () => {
        if (
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed' ||
          pc.iceConnectionState === 'failed' ||
          pc.iceConnectionState === 'closed' ||
          pc.iceConnectionState === 'disconnected'
        ) {
          handleState(pc.iceConnectionState);
        }
      };
    },
    [closePeer, rebuildConnectedPeerList]
  );

  const getOrCreatePeer = useCallback(
    (targetChannelId: string, remoteId: string, useStun: boolean): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteId);
      if (existing && existing.connectionState !== 'closed' && existing.connectionState !== 'failed') {
        return existing;
      }
      if (existing) closePeer(remoteId);

      const pc = new RTCPeerConnection(buildRtcConfig(useStun));
      peersRef.current.set(remoteId, pc);
      setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connecting' }));

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current as MediaStream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && profileRef.current) {
          broadcastEnvelope({
            kind: 'rtc:signal',
            channelId: targetChannelId,
            fromUid: profileRef.current.userId,
            toUid: remoteId,
            signalType: 'candidate',
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams?.[0] ?? new MediaStream([event.track]);
        wireRemoteAudio(remoteId, stream);
      };

      pc.ondatachannel = (event) => {
        wireDataChannel(remoteId, event.channel);
      };

      attachPeerLifecycle(pc, remoteId);
      return pc;
    },
    [attachPeerLifecycle, broadcastEnvelope, closePeer, wireDataChannel, wireRemoteAudio]
  );

  const flushPendingIce = useCallback(async (remoteId: string, pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current.get(remoteId);
    if (!queue || queue.length === 0) return;
    pendingIceRef.current.delete(remoteId);
    for (const c of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // Ignore stale candidate
      }
    }
  }, []);

  const ensureLocalMic = useCallback(async (): Promise<MediaStream | null> => {
    if (localStreamRef.current) return localStreamRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('This browser does not support WebRTC microphone access.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(selectedInputId ? { deviceId: { exact: selectedInputId } } : {}),
        },
      });
      localStreamRef.current = stream;
      applyMicTrackState();
      if (profileRef.current) {
        attachAnalyser(profileRef.current.userId, stream);
      }
      void refreshAudioDevices();
      return stream;
    } catch (error) {
      const name = (error as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError('Microphone permission denied. Allow microphone access to speak.');
      } else if (name === 'NotFoundError') {
        setVoiceError('No microphone detected. Connect a microphone and try again.');
      } else {
        setVoiceError('Could not access microphone.');
      }
      return null;
    }
  }, [applyMicTrackState, attachAnalyser, refreshAudioDevices, selectedInputId]);

  const handleIncoming = useCallback(
    (env: SignalEnvelope, source: 'tab' | 'direct-peer', dcPeerId?: string) => {
      const me = profileRef.current;

      if (
        env.kind === 'channel:upsert' ||
        env.kind === 'message:create' ||
        env.kind === 'message:update' ||
        env.kind === 'message:delete'
      ) {
        onEnvelopeRef.current(env);
        return;
      }

      if (env.kind === 'dc:ping') {
        if (dcPeerId && me) {
          peerNamesRef.current.set(dcPeerId, {
            name: sanitizeDisplayName(env.displayName),
            channelId: env.channelId,
            transport: 'direct-peer',
          });
          dcLastSeenRef.current.set(dcPeerId, Date.now());
          rebuildConnectedPeerList();
          const dc = dataChannelsRef.current.get(dcPeerId);
          if (dc && dc.readyState === 'open') {
            try {
              dc.send(
                JSON.stringify({
                  kind: 'dc:pong',
                  fromUid: me.userId,
                  displayName: sanitizeDisplayName(me.displayName),
                  channelId: activeChannelRef.current ?? env.channelId,
                  ts: env.ts,
                } satisfies SignalEnvelope)
              );
            } catch {
              // Ignore
            }
          }
        }
        return;
      }

      if (env.kind === 'dc:pong') {
        if (dcPeerId) {
          peerNamesRef.current.set(dcPeerId, {
            name: sanitizeDisplayName(env.displayName),
            channelId: env.channelId,
            transport: 'direct-peer',
          });
          dcLastSeenRef.current.set(dcPeerId, Date.now());
          rebuildConnectedPeerList();
        }
        return;
      }

      if (env.kind === 'voice:join') {
        if (me && env.participant.participantId === me.userId) return;
        upsertParticipant({ ...env.participant, transport: source, lastSeenAt: Date.now() });

        if (me && activeChannelRef.current === env.participant.channelId) {
          broadcastEnvelope({
            kind: 'voice:update',
            channelId: env.participant.channelId,
            participantId: me.userId,
            isMuted: isMutedRef.current,
            isDeafened: isDeafenedRef.current,
            lastSeenAt: Date.now(),
          });

          if (
            source === 'tab' &&
            !knownPeersRef.current.has(env.participant.participantId) &&
            me.userId > env.participant.participantId
          ) {
            knownPeersRef.current.add(env.participant.participantId);
            const pc = getOrCreatePeer(
              env.participant.channelId,
              env.participant.participantId,
              false
            );
            void (async () => {
              try {
                const offer = await pc.createOffer({ offerToReceiveAudio: true });
                await pc.setLocalDescription(offer);
                broadcastEnvelope({
                  kind: 'rtc:signal',
                  channelId: env.participant.channelId,
                  fromUid: me.userId,
                  toUid: env.participant.participantId,
                  signalType: 'offer',
                  sdp: offer.sdp,
                });
              } catch {
                knownPeersRef.current.delete(env.participant.participantId);
              }
            })();
          }
        }
        return;
      }

      if (env.kind === 'voice:update') {
        if (me && env.participantId === me.userId) return;
        setVoiceParticipants((prev) =>
          prev.map((p) =>
            p.participantId === env.participantId
              ? {
                  ...p,
                  isMuted: env.isMuted,
                  isDeafened: env.isDeafened,
                  lastSeenAt: Date.now(),
                }
              : p
          )
        );
        return;
      }

      if (env.kind === 'voice:leave') {
        closePeer(env.participantId, true);
        return;
      }

      if (env.kind === 'voice:ping') {
        if (me && activeChannelRef.current === env.channelId && env.fromUid !== me.userId) {
          broadcastEnvelope({
            kind: 'voice:join',
            participant: {
              participantId: me.userId,
              channelId: env.channelId,
              displayName: sanitizeDisplayName(me.displayName),
              isMuted: isMutedRef.current,
              isDeafened: isDeafenedRef.current,
              joinedAt: Date.now(),
              lastSeenAt: Date.now(),
              transport: source,
            },
          });
        }
        return;
      }

      if (env.kind === 'rtc:signal') {
        if (!me || env.toUid !== me.userId || activeChannelRef.current !== env.channelId) return;
        void (async () => {
          try {
            if (env.signalType === 'offer' && env.sdp) {
              const pc = getOrCreatePeer(env.channelId, env.fromUid, false);
              await pc.setRemoteDescription(
                new RTCSessionDescription({ type: 'offer', sdp: env.sdp })
              );
              await flushPendingIce(env.fromUid, pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              broadcastEnvelope({
                kind: 'rtc:signal',
                channelId: env.channelId,
                fromUid: me.userId,
                toUid: env.fromUid,
                signalType: 'answer',
                sdp: answer.sdp,
              });
            } else if (env.signalType === 'answer' && env.sdp) {
              const pc = peersRef.current.get(env.fromUid);
              if (pc && pc.signalingState !== 'stable') {
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'answer', sdp: env.sdp })
                );
                await flushPendingIce(env.fromUid, pc);
              }
            } else if (env.signalType === 'candidate' && env.candidate) {
              const pc = peersRef.current.get(env.fromUid);
              if (pc && pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(env.candidate));
              } else {
                const q = pendingIceRef.current.get(env.fromUid) ?? [];
                q.push(env.candidate);
                pendingIceRef.current.set(env.fromUid, q);
              }
            } else if (env.signalType === 'hangup') {
              closePeer(env.fromUid, true);
            }
          } catch (err) {
            console.warn('WebRTC signal error:', err);
          }
        })();
      }
    },
    [
      broadcastEnvelope,
      closePeer,
      flushPendingIce,
      getOrCreatePeer,
      rebuildConnectedPeerList,
      upsertParticipant,
    ]
  );

  const handleIncomingRef = useRef(handleIncoming);
  handleIncomingRef.current = handleIncoming;

  // BroadcastChannel setup — immediately announce leave on mount so refreshed tab clears stale state
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    bcRef.current = bc;
    bc.onmessage = (event: MessageEvent<SignalEnvelope>) => {
      if (event.data && typeof event.data === 'object') {
        handleIncomingRef.current(event.data, 'tab');
      }
    };
    if (uid) {
      bc.postMessage({
        kind: 'voice:leave',
        channelId: channelId ?? 'general',
        participantId: uid,
      } satisfies SignalEnvelope);
    }
    return () => {
      bc.close();
      bcRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  useEffect(() => {
    if (!channelId || !uid) return;
    bcRef.current?.postMessage({
      kind: 'voice:ping',
      fromUid: uid,
      channelId,
    } satisfies SignalEnvelope);
  }, [channelId, uid]);

  // Fast heartbeat for both same-device tabs and direct WebRTC DataChannel peers
  useEffect(() => {
    const tabTimer = window.setInterval(() => {
      const now = Date.now();
      setVoiceParticipants((prev) =>
        prev.filter((p) => {
          if (p.participantId === uid) return true;
          if (p.transport === 'direct-peer') {
            const dc = dataChannelsRef.current.get(p.participantId);
            return Boolean(dc && dc.readyState === 'open');
          }
          return now - p.lastSeenAt < TAB_STALE_MS;
        })
      );
      const currentChan = activeChannelRef.current;
      if (currentChan && uid) {
        bcRef.current?.postMessage({
          kind: 'voice:update',
          channelId: currentChan,
          participantId: uid,
          isMuted: isMutedRef.current,
          isDeafened: isDeafenedRef.current,
          lastSeenAt: now,
        } satisfies SignalEnvelope);
      }
    }, TAB_HEARTBEAT_MS);

    const dcTimer = window.setInterval(() => {
      const now = Date.now();
      const me = profileRef.current;
      dataChannelsRef.current.forEach((dc, peerId) => {
        if (peerId.startsWith('pending_')) return;
        const last = dcLastSeenRef.current.get(peerId) ?? now;
        if (dc.readyState !== 'open' || now - last > DC_TIMEOUT_MS) {
          closePeer(peerId, true);
          return;
        }
        if (me) {
          try {
            dc.send(
              JSON.stringify({
                kind: 'dc:ping',
                fromUid: me.userId,
                displayName: sanitizeDisplayName(me.displayName),
                channelId: activeChannelRef.current ?? 'general',
                ts: now,
              } satisfies SignalEnvelope)
            );
          } catch {
            closePeer(peerId, true);
          }
        }
      });
    }, DC_PING_INTERVAL_MS);

    return () => {
      window.clearInterval(tabTimer);
      window.clearInterval(dcTimer);
    };
  }, [closePeer, uid]);

  const leaveVoice = useCallback(async () => {
    closePairingTransport();
    const chan = activeChannelRef.current;
    const currentUid = profileRef.current?.userId;

    if (chan && currentUid) {
      broadcastEnvelope({ kind: 'voice:leave', channelId: chan, participantId: currentUid });
      peersRef.current.forEach((_pc, remoteId) => {
        broadcastEnvelope({
          kind: 'rtc:signal',
          channelId: chan,
          fromUid: currentUid,
          toUid: remoteId,
          signalType: 'hangup',
        });
      });
    }

    Array.from(peersRef.current.keys()).forEach((id) => closePeer(id, false));
    if (pairPcRef.current) {
      try {
        pairPcRef.current.close();
      } catch {
        // Ignore
      }
      pairPcRef.current = null;
    }
    knownPeersRef.current.clear();

    if (currentUid) detachAnalyser(currentUid);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    activeChannelRef.current = null;
    setActiveVoiceChannelId(null);
    setVoiceParticipants([]);
    setConnectedPeers([]);
    setPttActive(false);
    setSpeakingIds(new Set());
    setPairingPhase('idle');
    setPairingCode('');
    setPairingMessage(null);
    onVoiceStateChange?.(false);
  }, [broadcastEnvelope, closePairingTransport, closePeer, detachAnalyser, onVoiceStateChange]);

  const joinVoice = useCallback(async () => {
    if (!channelId || !profile) return;
    setVoiceError(null);
    setPeerNotice(null);
    setIsJoining(true);
    try {
      if (activeChannelRef.current && activeChannelRef.current !== channelId) {
        await leaveVoice();
      }
      const stream = await ensureLocalMic();
      if (!stream) return;

      const participant: VoiceParticipant = {
        participantId: profile.userId,
        channelId,
        displayName: sanitizeDisplayName(profile.displayName),
        isMuted: isMutedRef.current,
        isDeafened: isDeafenedRef.current,
        joinedAt: Date.now(),
        lastSeenAt: Date.now(),
        transport: 'tab',
      };
      activeChannelRef.current = channelId;
      setActiveVoiceChannelId(channelId);
      upsertParticipant(participant);
      broadcastEnvelope({ kind: 'voice:join', participant });
      broadcastEnvelope({ kind: 'voice:ping', fromUid: profile.userId, channelId });
      onVoiceStateChange?.(true);
    } finally {
      setIsJoining(false);
    }
  }, [
    broadcastEnvelope,
    channelId,
    ensureLocalMic,
    leaveVoice,
    onVoiceStateChange,
    profile,
    upsertParticipant,
  ]);

  // Promote a pending manual WebRTC connection once we know the peer's real UID & name
  const promotePendingPeer = useCallback(
    (pc: RTCPeerConnection, tempKey: string, remoteId: string, remoteName: string, chan: string) => {
      peersRef.current.delete(tempKey);
      peersRef.current.set(remoteId, pc);
      const pendingDc = dataChannelsRef.current.get(tempKey);
      if (pendingDc) {
        dataChannelsRef.current.delete(tempKey);
        wireDataChannel(remoteId, pendingDc, {
          name: remoteName,
          channelId: chan,
          transport: 'direct-peer',
        });
      }
      const pendingAudio = remoteAudiosRef.current.get(tempKey);
      if (pendingAudio) {
        remoteAudiosRef.current.delete(tempKey);
        remoteAudiosRef.current.set(remoteId, pendingAudio);
        if (pendingAudio.srcObject instanceof MediaStream) {
          detachAnalyser(tempKey);
          attachAnalyser(remoteId, pendingAudio.srcObject);
        }
      }
      attachPeerLifecycle(pc, remoteId);
      upsertParticipant({
        participantId: remoteId,
        channelId: chan,
        displayName: remoteName,
        isMuted: false,
        isDeafened: false,
        joinedAt: Date.now(),
        lastSeenAt: Date.now(),
        transport: 'direct-peer',
      });
    },
    [attachAnalyser, attachPeerLifecycle, detachAnalyser, upsertParticipant, wireDataChannel]
  );

  const startHandshakeTimeout = useCallback(
    (pc: RTCPeerConnection, code: string) => {
      clearPairTimeout();
      pairTimeoutRef.current = window.setTimeout(() => {
        pairTimeoutRef.current = null;
        if (!pairActiveRef.current) return;
        const dcOpen = Array.from(dataChannelsRef.current.values()).some(
          (dc) => dc.readyState === 'open'
        );
        if (pc.connectionState === 'connected' || dcOpen) return;

        const iceState = pc.iceConnectionState;
        const wasFirestore = pairIsFirestoreRef.current;
        const wasHost = pairRoleRef.current === 'host';
        closePairingTransport();
        try {
          pc.close();
        } catch {
          // Ignore
        }
        if (pairPcRef.current === pc) pairPcRef.current = null;
        if (wasFirestore && wasHost && code.length === 6) {
          void cleanupPairingRoom(code);
        }
        setPairingPhase('error');
        setPairingMessage(
          `Direct connection timed out (ICE: ${iceState}). Both devices must stay open during pairing. If one is on cellular or a strict school/work firewall, direct WebRTC media may be blocked—try Wi-Fi or generate a fresh code.`
        );
      }, PAIR_CONNECT_TIMEOUT_MS);
    },
    [clearPairTimeout, closePairingTransport]
  );

  // Start a 6-digit pairing session as HOST
  const startSixDigitHost = useCallback(
    async (useCrossDeviceRelay: boolean): Promise<string> => {
      if (!channelId || !profile) throw new Error('Enter a channel first.');
      cancelPairing();
      setVoiceError(null);
      setPeerNotice(null);
      setPairingPhase('starting');
      setPairingMessage('Starting microphone and creating 6-digit pairing room…');

      const stream = await ensureLocalMic();
      if (!stream) {
        setPairingPhase('error');
        setPairingMessage('Microphone permission is required for voice pairing.');
        throw new Error('Microphone permission is required for voice pairing.');
      }

      let code = generateSixDigitCode();
      if (useCrossDeviceRelay) {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          try {
            const existingSnap = await getDoc(doc(db, 'pairings', code));
            if (!existingSnap.exists()) break;
            code = generateSixDigitCode();
          } catch (err) {
            logFirestoreIssue(err, OperationType.GET, `pairings/${code}`, profile.userId);
            setPairingPhase('error');
            setPairingMessage('Could not reach the pairing database. Check your internet connection and try again.');
            throw new Error('Could not reach the pairing database.');
          }
        }
      }

      const localChannelName = `openline-pair-${code}`;
      const pc = new RTCPeerConnection(buildRtcConfig(useCrossDeviceRelay));
      const tempKey = `pending_${code}`;

      pairCodeRef.current = code;
      pairRoleRef.current = 'host';
      pairIsFirestoreRef.current = useCrossDeviceRelay;
      pairActiveRef.current = true;
      pairPcRef.current = pc;
      pairHandledAnswerRef.current = false;
      pairPendingIceRef.current = [];
      pairSeenCandIdsRef.current.clear();

      peersRef.current.set(tempKey, pc);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const dc = pc.createDataChannel('openline-chat');
      wireDataChannel(tempKey, dc, {
        name: 'Peer',
        channelId,
        transport: 'direct-peer',
      });

      pc.ontrack = (event) => {
        const remoteStream = event.streams?.[0] ?? new MediaStream([event.track]);
        const id = pairRemoteUidRef.current ?? tempKey;
        wireRemoteAudio(id, remoteStream);
      };

      const applyRemoteAnswer = (remoteUid: string, remoteNameRaw: string, answerSdp: string) => {
        if (pairHandledAnswerRef.current || !pairActiveRef.current) return;
        pairHandledAnswerRef.current = true;
        pairRemoteUidRef.current = remoteUid;
        const remoteName = sanitizeDisplayName(remoteNameRaw);
        setPairingPhase('connecting');
        setPairingMessage(`Answer received from ${remoteName}. Opening direct WebRTC link…`);
        startHandshakeTimeout(pc, code);
        promotePendingPeer(pc, tempKey, remoteUid, remoteName, channelId);
        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: answerSdp }));
            for (const c of pairPendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
            pairPendingIceRef.current = [];
          } catch {
            clearPairTimeout();
            setPairingPhase('error');
            setPairingMessage('Could not finish WebRTC handshake. Generate a new code and try again.');
          }
        })();
      };

      const applyRemoteCandidate = (candInit: RTCIceCandidateInit) => {
        if (pc.remoteDescription) {
          void pc.addIceCandidate(new RTCIceCandidate(candInit)).catch(() => {});
        } else {
          pairPendingIceRef.current.push(candInit);
        }
      };

      if (useCrossDeviceRelay) {
        let docCreated = false;
        const bufferedLocalCands: NonNullable<ReturnType<typeof serializeCandidate>>[] = [];

        const writeHostCandidate = (payload: NonNullable<ReturnType<typeof serializeCandidate>>) => {
          if (!pairActiveRef.current) return;
          void addDoc(collection(db, 'pairings', code, 'candidates'), payload).catch((err) => {
            if (pairActiveRef.current) {
              logFirestoreIssue(err, OperationType.CREATE, `pairings/${code}/candidates`, profileRef.current?.userId);
            }
          });
        };

        pc.onicecandidate = (event) => {
          if (!event.candidate || !profileRef.current || !pairActiveRef.current) return;
          const payload = serializeCandidate(code, profileRef.current.userId, 'host', event.candidate);
          if (!payload) return;
          if (docCreated) {
            writeHostCandidate(payload);
          } else {
            bufferedLocalCands.push(payload);
          }
        };

        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        const offerSdp = (pc.localDescription?.sdp ?? offer.sdp ?? '').slice(0, MAX_SDP_LEN);
        if (!offerSdp) {
          cancelPairing();
          setPairingPhase('error');
          setPairingMessage('Could not generate a WebRTC offer in this browser.');
          throw new Error('Could not generate WebRTC offer.');
        }

        const roomRef = doc(db, 'pairings', code);
        try {
          await setDoc(roomRef, {
            code,
            channelId,
            hostUid: profile.userId,
            hostName: sanitizeDisplayName(profile.displayName),
            offerSdp,
            answerUid: '',
            answerName: '',
            answerSdp: '',
            status: 'waiting',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          logFirestoreIssue(err, OperationType.CREATE, `pairings/${code}`, profile.userId);
          closePairingTransport();
          try {
            pc.close();
          } catch {
            // Ignore
          }
          setPairingPhase('error');
          setPairingMessage('Could not save the 6-digit pairing room. Please try again.');
          throw new Error('Could not save pairing room.');
        }

        docCreated = true;
        for (const payload of bufferedLocalCands) {
          writeHostCandidate(payload);
        }
        bufferedLocalCands.length = 0;

        pairUnsubRef.current = onSnapshot(
          roomRef,
          (snap) => {
            if (!snap.exists() || !pairActiveRef.current) return;
            const data = snap.data() as {
              status?: string;
              answerUid?: string;
              answerName?: string;
              answerSdp?: string;
            };
            if (data.status === 'answered' && data.answerUid && data.answerSdp) {
              applyRemoteAnswer(data.answerUid, data.answerName ?? 'Peer', data.answerSdp);
            }
          },
          (err) => {
            if (!pairActiveRef.current) return;
            logFirestoreIssue(err, OperationType.GET, `pairings/${code}`, profileRef.current?.userId);
            setPairingPhase('error');
            setPairingMessage('Lost connection to the pairing room. Generate a new code and try again.');
          }
        );

        const candsQuery = query(
          collection(db, 'pairings', code, 'candidates'),
          where('code', '==', code),
          limit(100)
        );
        pairCandUnsubRef.current = onSnapshot(
          candsQuery,
          (snap) => {
            if (!pairActiveRef.current) return;
            snap.docChanges().forEach((change) => {
              if (change.type !== 'added') return;
              if (pairSeenCandIdsRef.current.has(change.doc.id)) return;
              pairSeenCandIdsRef.current.add(change.doc.id);
              const d = change.doc.data() as {
                role?: string;
                fromUid?: string;
                candidate?: string;
                sdpMid?: string;
                sdpMLineIndex?: number;
              };
              if (d.role !== 'joiner' || !d.candidate) return;
              applyRemoteCandidate({
                candidate: d.candidate,
                sdpMid: d.sdpMid || undefined,
                sdpMLineIndex: typeof d.sdpMLineIndex === 'number' && d.sdpMLineIndex >= 0 ? d.sdpMLineIndex : undefined,
              });
            });
          },
          (err) => {
            if (!pairActiveRef.current) return;
            logFirestoreIssue(err, OperationType.LIST, `pairings/${code}/candidates`, profileRef.current?.userId);
          }
        );
      } else {
        // Same-device tabs only via BroadcastChannel
        const sendLocal = (msg: PairingRelayMessage) => {
          try {
            pairBcRef.current?.postMessage(msg);
          } catch {
            // Ignore
          }
        };

        pc.onicecandidate = (event) => {
          if (event.candidate && profileRef.current && pairActiveRef.current) {
            sendLocal({
              t: 'ice',
              fromUid: profileRef.current.userId,
              fromName: sanitizeDisplayName(profileRef.current.displayName),
              channelId,
              toUid: pairRemoteUidRef.current ?? undefined,
              candidate: event.candidate.toJSON(),
              ts: Date.now(),
            });
          }
        };

        if (typeof BroadcastChannel !== 'undefined') {
          const pairBc = new BroadcastChannel(localChannelName);
          pairBcRef.current = pairBc;
          pairBc.onmessage = (e: MessageEvent<PairingRelayMessage>) => {
            const msg = e.data;
            if (!msg || !profileRef.current || msg.fromUid === profileRef.current.userId) return;
            if (msg.t === 'answer' && msg.sdp?.sdp) {
              applyRemoteAnswer(msg.fromUid, msg.fromName, msg.sdp.sdp);
            } else if (msg.t === 'ice' && msg.candidate && (!msg.toUid || msg.toUid === profileRef.current.userId)) {
              applyRemoteCandidate(msg.candidate);
            }
          };
        }

        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);

        const offerMsg: PairingRelayMessage = {
          t: 'offer',
          fromUid: profile.userId,
          fromName: sanitizeDisplayName(profile.displayName),
          channelId,
          sdp: pc.localDescription as RTCSessionDescriptionInit,
          ts: Date.now(),
        };
        sendLocal(offerMsg);

        if (pairBcRef.current) {
          const reannounce = () => {
            if (pairBcRef.current && !pairHandledAnswerRef.current && pairActiveRef.current) {
              pairBcRef.current.postMessage(offerMsg);
              window.setTimeout(reannounce, 1500);
            }
          };
          window.setTimeout(reannounce, 1500);
        }
      }

      if (!activeChannelRef.current) {
        activeChannelRef.current = channelId;
        setActiveVoiceChannelId(channelId);
        upsertParticipant({
          participantId: profile.userId,
          channelId,
          displayName: sanitizeDisplayName(profile.displayName),
          isMuted: isMutedRef.current,
          isDeafened: isDeafenedRef.current,
          joinedAt: Date.now(),
          lastSeenAt: Date.now(),
          transport: 'direct-peer',
        });
        onVoiceStateChange?.(true);
      }

      setPairingCode(code);
      setPairingPhase('waiting');
      setPairingMessage(
        useCrossDeviceRelay
          ? `Code ${formatSixDigitCode(code)} saved. Waiting for the other device to enter it…`
          : 'Waiting for another tab on this device to enter this 6-digit code…'
      );

      return code;
    },
    [
      cancelPairing,
      channelId,
      clearPairTimeout,
      closePairingTransport,
      ensureLocalMic,
      onVoiceStateChange,
      profile,
      promotePendingPeer,
      startHandshakeTimeout,
      upsertParticipant,
      wireDataChannel,
      wireRemoteAudio,
    ]
  );

  // Join a 6-digit pairing session as JOINER
  const joinWithSixDigitCode = useCallback(
    async (rawCode: string, useCrossDeviceRelay: boolean): Promise<void> => {
      const code = normalizeSixDigitCode(rawCode);
      if (code.length !== 6) {
        setPairingPhase('error');
        setPairingMessage('Please enter all 6 digits.');
        return;
      }
      if (!channelId || !profile) {
        setPairingPhase('error');
        setPairingMessage('Enter a channel first.');
        return;
      }

      cancelPairing();
      setVoiceError(null);
      setPeerNotice(null);
      setPairingCode(code);
      setPairingPhase('connecting');

      if (useCrossDeviceRelay) {
        setPairingMessage(`Checking pairing room ${formatSixDigitCode(code)}…`);
        const roomRef = doc(db, 'pairings', code);
        let roomData: {
          channelId: string;
          hostUid: string;
          hostName: string;
          offerSdp: string;
          status: string;
          answerUid?: string;
        };

        try {
          const snap = await getDoc(roomRef);
          if (!snap.exists()) {
            setPairingPhase('error');
            setPairingMessage(`No room found for ${formatSixDigitCode(code)}. Check the 6 digits and try again.`);
            return;
          }
          roomData = snap.data() as typeof roomData;
        } catch (err) {
          logFirestoreIssue(err, OperationType.GET, `pairings/${code}`, profile.userId);
          setPairingPhase('error');
          setPairingMessage('Could not reach the pairing database. Check your internet connection and try again.');
          return;
        }

        if (roomData.status === 'closed') {
          setPairingPhase('error');
          setPairingMessage(`Room ${formatSixDigitCode(code)} has already closed. Ask for a new 6-digit code.`);
          return;
        }
        if (roomData.status === 'answered' && roomData.answerUid && roomData.answerUid !== profile.userId) {
          setPairingPhase('error');
          setPairingMessage(`Room ${formatSixDigitCode(code)} is already paired with another device. Ask for a new code.`);
          return;
        }
        if (roomData.hostUid === profile.userId) {
          setPairingPhase('error');
          setPairingMessage('You generated this code on this tab. Enter it on a second device or tab.');
          return;
        }

        setPairingMessage(`Found ${sanitizeDisplayName(roomData.hostName)}. Starting microphone…`);
        const stream = await ensureLocalMic();
        if (!stream) {
          setPairingPhase('error');
          setPairingMessage('Microphone permission is required for voice pairing.');
          return;
        }

        const remoteId = roomData.hostUid;
        const remoteName = sanitizeDisplayName(roomData.hostName);
        pairCodeRef.current = code;
        pairRoleRef.current = 'joiner';
        pairIsFirestoreRef.current = true;
        pairActiveRef.current = true;
        pairRemoteUidRef.current = remoteId;
        pairPendingIceRef.current = [];
        pairSeenCandIdsRef.current.clear();

        const pc = getOrCreatePeer(channelId, remoteId, true);
        pairPcRef.current = pc;
        peerNamesRef.current.set(remoteId, {
          name: remoteName,
          channelId,
          transport: 'direct-peer',
        });

        pc.onicecandidate = (event) => {
          if (!event.candidate || !profileRef.current || !pairActiveRef.current) return;
          const payload = serializeCandidate(code, profileRef.current.userId, 'joiner', event.candidate);
          if (!payload) return;
          void addDoc(collection(db, 'pairings', code, 'candidates'), payload).catch((err) => {
            if (pairActiveRef.current) {
              logFirestoreIssue(err, OperationType.CREATE, `pairings/${code}/candidates`, profileRef.current?.userId);
            }
          });
        };

        if (!activeChannelRef.current) {
          activeChannelRef.current = channelId;
          setActiveVoiceChannelId(channelId);
          upsertParticipant({
            participantId: profile.userId,
            channelId,
            displayName: sanitizeDisplayName(profile.displayName),
            isMuted: isMutedRef.current,
            isDeafened: isDeafenedRef.current,
            joinedAt: Date.now(),
            lastSeenAt: Date.now(),
            transport: 'direct-peer',
          });
          onVoiceStateChange?.(true);
        }

        upsertParticipant({
          participantId: remoteId,
          channelId,
          displayName: remoteName,
          isMuted: false,
          isDeafened: false,
          joinedAt: Date.now(),
          lastSeenAt: Date.now(),
          transport: 'direct-peer',
        });

        // Subscribe to all host ICE candidates (including those gathered before we joined)
        const candsQuery = query(
          collection(db, 'pairings', code, 'candidates'),
          where('code', '==', code),
          limit(100)
        );
        pairCandUnsubRef.current = onSnapshot(
          candsQuery,
          (snap) => {
            if (!pairActiveRef.current) return;
            snap.docChanges().forEach((change) => {
              if (change.type !== 'added') return;
              if (pairSeenCandIdsRef.current.has(change.doc.id)) return;
              pairSeenCandIdsRef.current.add(change.doc.id);
              const d = change.doc.data() as {
                role?: string;
                candidate?: string;
                sdpMid?: string;
                sdpMLineIndex?: number;
              };
              if (d.role !== 'host' || !d.candidate) return;
              const candInit: RTCIceCandidateInit = {
                candidate: d.candidate,
                sdpMid: d.sdpMid || undefined,
                sdpMLineIndex: typeof d.sdpMLineIndex === 'number' && d.sdpMLineIndex >= 0 ? d.sdpMLineIndex : undefined,
              };
              if (pc.remoteDescription) {
                void pc.addIceCandidate(new RTCIceCandidate(candInit)).catch(() => {});
              } else {
                pairPendingIceRef.current.push(candInit);
              }
            });
          },
          (err) => {
            if (!pairActiveRef.current) return;
            logFirestoreIssue(err, OperationType.LIST, `pairings/${code}/candidates`, profileRef.current?.userId);
          }
        );

        try {
          setPairingMessage(`Connecting directly to ${remoteName}…`);
          await pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'offer', sdp: roomData.offerSdp })
          );
          for (const c of pairPendingIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          pairPendingIceRef.current = [];
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const answerSdp = (pc.localDescription?.sdp ?? answer.sdp ?? '').slice(0, MAX_SDP_LEN);
          await updateDoc(roomRef, {
            answerUid: profile.userId,
            answerName: sanitizeDisplayName(profile.displayName),
            answerSdp,
            status: 'answered',
            updatedAt: serverTimestamp(),
          });
          setPairingMessage(`Sent answer to ${remoteName}. Opening direct WebRTC link…`);
          startHandshakeTimeout(pc, code);
        } catch (err) {
          logFirestoreIssue(err, OperationType.UPDATE, `pairings/${code}`, profile.userId);
          closePairingTransport();
          closePeer(remoteId, false);
          setPairingPhase('error');
          setPairingMessage('Could not finish pairing with that code. Ask for a fresh 6-digit code and try again.');
        }
        return;
      }

      // Same-device tabs only via BroadcastChannel
      setPairingMessage('Starting microphone and looking for that 6-digit code on this device…');
      const stream = await ensureLocalMic();
      if (!stream) {
        setPairingPhase('error');
        setPairingMessage('Microphone permission is required for voice pairing.');
        return;
      }

      const localChannelName = `openline-pair-${code}`;
      pairCodeRef.current = code;
      pairRoleRef.current = 'joiner';
      pairIsFirestoreRef.current = false;
      pairActiveRef.current = true;
      pairHandledOfferRef.current = false;
      pairPendingIceRef.current = [];

      const sendLocal = (msg: PairingRelayMessage) => {
        try {
          pairBcRef.current?.postMessage(msg);
        } catch {
          // Ignore
        }
      };

      const handleLocalMsg = (msg: PairingRelayMessage) => {
        if (!profileRef.current || msg.fromUid === profileRef.current.userId || !pairActiveRef.current) return;

        if (msg.t === 'offer' && msg.sdp && !pairHandledOfferRef.current) {
          pairHandledOfferRef.current = true;
          const remoteId = msg.fromUid;
          const remoteName = sanitizeDisplayName(msg.fromName);
          pairRemoteUidRef.current = remoteId;
          setPairingMessage(`Found ${remoteName}. Completing direct WebRTC connection…`);

          const pc = getOrCreatePeer(channelId, remoteId, false);
          pairPcRef.current = pc;
          peerNamesRef.current.set(remoteId, {
            name: remoteName,
            channelId,
            transport: 'direct-peer',
          });
          pc.onicecandidate = (event) => {
            if (event.candidate && profileRef.current && pairActiveRef.current) {
              sendLocal({
                t: 'ice',
                fromUid: profileRef.current.userId,
                fromName: sanitizeDisplayName(profileRef.current.displayName),
                channelId,
                toUid: remoteId,
                candidate: event.candidate.toJSON(),
                ts: Date.now(),
              });
            }
          };

          if (!activeChannelRef.current) {
            activeChannelRef.current = channelId;
            setActiveVoiceChannelId(channelId);
            upsertParticipant({
              participantId: profile.userId,
              channelId,
              displayName: sanitizeDisplayName(profile.displayName),
              isMuted: isMutedRef.current,
              isDeafened: isDeafenedRef.current,
              joinedAt: Date.now(),
              lastSeenAt: Date.now(),
              transport: 'direct-peer',
            });
            onVoiceStateChange?.(true);
          }

          upsertParticipant({
            participantId: remoteId,
            channelId,
            displayName: remoteName,
            isMuted: false,
            isDeafened: false,
            joinedAt: Date.now(),
            lastSeenAt: Date.now(),
            transport: 'direct-peer',
          });

          startHandshakeTimeout(pc, code);

          void (async () => {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
              for (const c of pairPendingIceRef.current) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
              }
              pairPendingIceRef.current = [];
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendLocal({
                t: 'answer',
                fromUid: profileRef.current!.userId,
                fromName: sanitizeDisplayName(profileRef.current!.displayName),
                channelId,
                toUid: remoteId,
                sdp: pc.localDescription as RTCSessionDescriptionInit,
                ts: Date.now(),
              });
            } catch {
              clearPairTimeout();
              setPairingPhase('error');
              setPairingMessage('Could not accept that invite. Generate a new 6-digit code and try again.');
            }
          })();
        } else if (
          msg.t === 'ice' &&
          msg.candidate &&
          (!msg.toUid || msg.toUid === profileRef.current.userId)
        ) {
          const pc = pairPcRef.current;
          if (pc && pc.remoteDescription) {
            void pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
          } else {
            pairPendingIceRef.current.push(msg.candidate);
          }
        }
      };

      if (typeof BroadcastChannel !== 'undefined') {
        const pairBc = new BroadcastChannel(localChannelName);
        pairBcRef.current = pairBc;
        pairBc.onmessage = (e: MessageEvent<PairingRelayMessage>) => {
          if (e.data) handleLocalMsg(e.data);
        };
      }

      pairTimeoutRef.current = window.setTimeout(() => {
        pairTimeoutRef.current = null;
        if (!pairHandledOfferRef.current && pairActiveRef.current) {
          closePairingTransport();
          setPairingPhase('error');
          setPairingMessage(`No local tab found hosting ${formatSixDigitCode(code)}. Check the code or enable cross-device pairing.`);
        }
      }, PAIR_CONNECT_TIMEOUT_MS);
    },
    [
      cancelPairing,
      channelId,
      clearPairTimeout,
      closePairingTransport,
      closePeer,
      ensureLocalMic,
      getOrCreatePeer,
      onVoiceStateChange,
      profile,
      startHandshakeTimeout,
      upsertParticipant,
    ]
  );

  const disconnectPeer = useCallback(
    (peerId: string) => {
      const me = profileRef.current;
      const dc = dataChannelsRef.current.get(peerId);
      if (dc && dc.readyState === 'open' && me) {
        try {
          dc.send(
            JSON.stringify({
              kind: 'voice:leave',
              channelId: activeChannelRef.current ?? 'general',
              participantId: me.userId,
            } satisfies SignalEnvelope)
          );
        } catch {
          // Ignore
        }
      }
      closePeer(peerId, false);
      setPeerNotice('Peer disconnected.');
    },
    [closePeer]
  );

  const switchInputDevice = useCallback(
    async (deviceId: string) => {
      setSelectedInputId(deviceId);
      if (!activeChannelRef.current || !localStreamRef.current || !profileRef.current) return;
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          },
        });
        const newTrack = newStream.getAudioTracks()[0];
        if (!newTrack) return;
        const oldStream = localStreamRef.current;
        localStreamRef.current = newStream;
        applyMicTrackState();
        attachAnalyser(profileRef.current.userId, newStream);
        peersRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
          if (sender) void sender.replaceTrack(newTrack).catch(() => {});
        });
        oldStream.getTracks().forEach((t) => t.stop());
      } catch {
        setVoiceError('Could not switch microphone device.');
      }
    },
    [applyMicTrackState, attachAnalyser]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      const chan = activeChannelRef.current;
      const currentUid = profileRef.current?.userId;
      if (chan && currentUid) {
        broadcastEnvelope({
          kind: 'voice:update',
          channelId: chan,
          participantId: currentUid,
          isMuted: next,
          isDeafened: isDeafenedRef.current,
          lastSeenAt: Date.now(),
        });
        setVoiceParticipants((list) =>
          list.map((p) => (p.participantId === currentUid ? { ...p, isMuted: next } : p))
        );
      }
      return next;
    });
  }, [broadcastEnvelope]);

  const toggleDeafen = useCallback(() => {
    setIsDeafened((prev) => {
      const next = !prev;
      const chan = activeChannelRef.current;
      const currentUid = profileRef.current?.userId;
      if (chan && currentUid) {
        broadcastEnvelope({
          kind: 'voice:update',
          channelId: chan,
          participantId: currentUid,
          isMuted: isMutedRef.current,
          isDeafened: next,
          lastSeenAt: Date.now(),
        });
        setVoiceParticipants((list) =>
          list.map((p) => (p.participantId === currentUid ? { ...p, isDeafened: next } : p))
        );
      }
      return next;
    });
  }, [broadcastEnvelope]);

  const setPeerVolume = useCallback((peerId: string, volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPeerVolumes((prev) => ({ ...prev, [peerId]: clamped }));
  }, []);

  // Push-to-Talk Spacebar listener
  useEffect(() => {
    if (!activeVoiceChannelId || !pushToTalk) {
      setPttActive(false);
      return;
    }
    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const t = el.tagName;
      return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || el.isContentEditable;
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isEditable(e.target)) {
        e.preventDefault();
        setPttActive(true);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setPttActive(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [activeVoiceChannelId, pushToTalk]);

  // Clean shutdown on refresh / tab close so remote peers immediately clear the link
  useEffect(() => {
    const onUnload = () => {
      const chan = activeChannelRef.current;
      const currentUid = profileRef.current?.userId;
      closePairingTransport();
      if (chan && currentUid) {
        broadcastEnvelope({ kind: 'voice:leave', channelId: chan, participantId: currentUid });
      }
      peersRef.current.forEach((pc) => {
        try {
          pc.close();
        } catch {
          // Ignore
        }
      });
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      void leaveVoice();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleParticipants = voiceParticipants.filter(
    (p) => !channelId || p.channelId === channelId
  );

  return {
    voiceParticipants: visibleParticipants,
    allVoiceParticipants: voiceParticipants,
    activeVoiceChannelId,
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
    connectedPeers,
    pairingCode,
    pairingPhase,
    pairingMessage,
    broadcastEnvelope,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    setPushToTalk,
    setPeerVolume,
    switchInputDevice,
    startSixDigitHost,
    joinWithSixDigitCode,
    cancelPairing,
    disconnectPeer,
    clearVoiceError: () => setVoiceError(null),
    clearPeerNotice: () => setPeerNotice(null),
  };
}
