import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  PeerConnectionStatus,
  UserProfile,
  VoiceParticipant,
  VoiceSignal,
  VoiceSignalType,
} from '../lib/types';
import {
  sanitizeDisplayName,
  sanitizePhotoUrl,
  VALIDATION,
} from '../lib/validation';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

const HEARTBEAT_INTERVAL_MS = 25000;
const STALE_PARTICIPANT_MS = 90000;
const SPEAKING_THRESHOLD = 0.035;

interface UseVoiceChatArgs {
  channelId: string | null;
  profile: UserProfile | null;
  authReady: boolean;
  onVoiceStateChange?: (inVoice: boolean) => void;
}

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

export function useVoiceChat({
  channelId,
  profile,
  authReady,
  onVoiceStateChange,
}: UseVoiceChatArgs) {
  const [voiceParticipants, setVoiceParticipants] = useState<VoiceParticipant[]>([]);
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [pushToTalk, setPushToTalk] = useState(false);
  const [pttActive, setPttActive] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingIds, setSpeakingIds] = useState<Set<string>>(new Set());
  const [peerStatuses, setPeerStatuses] = useState<Record<string, PeerConnectionStatus>>({});
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [inputDevices, setInputDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('');

  const uid = profile?.userId ?? null;
  const isInVoiceThisChannel =
    activeVoiceChannelId !== null && activeVoiceChannelId === channelId;

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, AnalyserNode>>(new Map());
  const analyserSourcesRef = useRef<Map<string, MediaStreamAudioSourceNode>>(new Map());
  const rafRef = useRef<number | null>(null);
  const activeChannelRef = useRef<string | null>(null);
  const profileRef = useRef<UserProfile | null>(profile);
  const isMutedRef = useRef(isMuted);
  const isDeafenedRef = useRef(isDeafened);
  const pttRef = useRef(pushToTalk);
  const pttActiveRef = useRef(pttActive);
  const peerVolumesRef = useRef(peerVolumes);
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const knownPeersRef = useRef<Set<string>>(new Set());

  profileRef.current = profile;
  isMutedRef.current = isMuted;
  isDeafenedRef.current = isDeafened;
  pttRef.current = pushToTalk;
  pttActiveRef.current = pttActive;
  peerVolumesRef.current = peerVolumes;
  activeChannelRef.current = activeVoiceChannelId;

  // Keep local microphone track enabled state synchronized with Mute / Push-to-Talk
  const applyMicTrackState = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const shouldTransmit = pttRef.current ? pttActiveRef.current && !isMutedRef.current : !isMutedRef.current;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = shouldTransmit;
    });
  }, []);

  useEffect(() => {
    applyMicTrackState();
  }, [isMuted, pushToTalk, pttActive, applyMicTrackState]);

  // Keep remote audio element volume/mute synchronized
  useEffect(() => {
    remoteAudiosRef.current.forEach((audioEl, peerId) => {
      audioEl.muted = isDeafened;
      const vol = peerVolumes[peerId];
      audioEl.volume = typeof vol === 'number' ? Math.max(0, Math.min(1, vol)) : 1;
    });
  }, [isDeafened, peerVolumes]);

  // Refresh audio input device list
  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      setInputDevices(inputs);
    } catch {
      // Ignore enumeration errors
    }
  }, []);

  // Attach analyser for real-time speaking detection
  const attachAnalyser = useCallback((id: string, stream: MediaStream) => {
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const existingSource = analyserSourcesRef.current.get(id);
      if (existingSource) {
        existingSource.disconnect();
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);
      analyserSourcesRef.current.set(id, source);
      analysersRef.current.set(id, analyser);
    } catch {
      // Web Audio API optional fallback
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

    const buffer = new Uint8Array(128);
    let lastEmit = 0;

    const tick = (now: number) => {
      if (now - lastEmit > 90) {
        lastEmit = now;
        const nextSpeaking = new Set<string>();
        analysersRef.current.forEach((analyser, id) => {
          if (id === uid) {
            const canSpeak = pttRef.current
              ? pttActiveRef.current && !isMutedRef.current
              : !isMutedRef.current;
            if (!canSpeak) return;
          }
          analyser.getByteTimeDomainData(buffer);
          let sumSq = 0;
          for (let i = 0; i < buffer.length; i += 1) {
            const v = (buffer[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / buffer.length);
          if (rms > SPEAKING_THRESHOLD) {
            nextSpeaking.add(id);
          }
        });
        setSpeakingIds((prev) => {
          if (prev.size === nextSpeaking.size) {
            let same = true;
            prev.forEach((id) => {
              if (!nextSpeaking.has(id)) same = false;
            });
            if (same) return prev;
          }
          return nextSpeaking;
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

  // Helper to send a directed WebRTC signaling doc
  const emitSignal = useCallback(
    async (
      targetChannelId: string,
      toUid: string,
      type: VoiceSignalType,
      extras?: {
        sdp?: string;
        candidate?: string;
        sdpMid?: string;
        sdpMLineIndex?: number;
      }
    ) => {
      const currentUid = profileRef.current?.userId;
      if (!currentUid || currentUid === toUid) return;
      const path = `channels/${targetChannelId}/signals`;
      try {
        await addDoc(collection(db, 'channels', targetChannelId, 'signals'), {
          channelId: targetChannelId,
          fromUid: currentUid,
          toUid,
          type,
          sdp: (extras?.sdp ?? '').slice(0, VALIDATION.SDP_MAX),
          candidate: (extras?.candidate ?? '').slice(0, VALIDATION.CANDIDATE_MAX),
          sdpMid: (extras?.sdpMid ?? '').slice(0, VALIDATION.SDP_MID_MAX),
          sdpMLineIndex:
            typeof extras?.sdpMLineIndex === 'number' &&
            extras.sdpMLineIndex >= -1 &&
            extras.sdpMLineIndex <= 32
              ? Math.trunc(extras.sdpMLineIndex)
              : -1,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        console.warn('Voice signaling write failed:', path, error);
      }
    },
    []
  );

  // Tear down a single peer connection
  const closePeer = useCallback(
    (peerId: string) => {
      const pc = peersRef.current.get(peerId);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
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
      setPeerStatuses((prev) => {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
    },
    [detachAnalyser]
  );

  // Ensure a peer connection exists for a given remote UID
  const getOrCreatePeer = useCallback(
    (targetChannelId: string, remoteUid: string): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteUid);
      if (existing && existing.connectionState !== 'closed') {
        return existing;
      }
      if (existing) {
        closePeer(remoteUid);
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(remoteUid, pc);
      setPeerStatuses((prev) => ({ ...prev, [remoteUid]: 'connecting' }));

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current as MediaStream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void emitSignal(targetChannelId, remoteUid, 'candidate', {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid ?? '',
            sdpMLineIndex: event.candidate.sdpMLineIndex ?? -1,
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (!stream) return;
        let audioEl = remoteAudiosRef.current.get(remoteUid);
        if (!audioEl) {
          audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          audioEl.style.display = 'none';
          document.body.appendChild(audioEl);
          remoteAudiosRef.current.set(remoteUid, audioEl);
        }
        audioEl.srcObject = stream;
        audioEl.muted = isDeafenedRef.current;
        const vol = peerVolumesRef.current[remoteUid];
        audioEl.volume = typeof vol === 'number' ? Math.max(0, Math.min(1, vol)) : 1;
        void audioEl.play().catch(() => {});
        attachAnalyser(remoteUid, stream);
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          setPeerStatuses((prev) => ({ ...prev, [remoteUid]: 'connected' }));
        } else if (state === 'failed') {
          setPeerStatuses((prev) => ({ ...prev, [remoteUid]: 'failed' }));
        } else if (state === 'connecting' || state === 'new') {
          setPeerStatuses((prev) => ({ ...prev, [remoteUid]: 'connecting' }));
        } else if (state === 'closed') {
          closePeer(remoteUid);
        }
      };

      return pc;
    },
    [attachAnalyser, closePeer, emitSignal]
  );

  // Flush queued ICE candidates once remote description is applied
  const flushPendingIce = useCallback(async (remoteUid: string, pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current.get(remoteUid);
    if (!queue || queue.length === 0) return;
    pendingIceRef.current.delete(remoteUid);
    for (const candidateInit of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidateInit));
      } catch {
        // Ignore stale candidate
      }
    }
  }, []);

  // Leave voice completely and clean up media + Firestore presence
  const leaveVoice = useCallback(async () => {
    const currentChan = activeChannelRef.current;
    const currentUid = profileRef.current?.userId;

    // Notify connected peers
    if (currentChan && currentUid) {
      const peerIds = Array.from(peersRef.current.keys());
      await Promise.allSettled(
        peerIds.map((pid) => emitSignal(currentChan, pid, 'hangup'))
      );
    }

    // Close all peer connections
    Array.from(peersRef.current.keys()).forEach((pid) => closePeer(pid));
    peersRef.current.clear();
    pendingIceRef.current.clear();
    processedSignalsRef.current.clear();
    knownPeersRef.current.clear();

    // Stop local mic
    if (currentUid) {
      detachAnalyser(currentUid);
    }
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
    setPttActive(false);
    setPeerStatuses({});
    setSpeakingIds(new Set());
    onVoiceStateChange?.(false);

    if (currentChan && currentUid) {
      try {
        await deleteDoc(doc(db, 'channels', currentChan, 'voiceParticipants', currentUid));
      } catch {
        // Ignore cleanup failure
      }
    }
  }, [closePeer, detachAnalyser, emitSignal, onVoiceStateChange]);

  // Join the current channel's voice room
  const joinVoice = useCallback(async () => {
    if (!channelId || !profile) return;
    setVoiceError(null);
    setIsJoining(true);

    try {
      if (activeChannelRef.current && activeChannelRef.current !== channelId) {
        await leaveVoice();
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Your browser does not support WebRTC microphone capture.');
      }

      const constraints: MediaStreamConstraints = {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(selectedInputId ? { deviceId: { exact: selectedInputId } } : {}),
        },
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStreamRef.current = stream;
      applyMicTrackState();
      attachAnalyser(profile.userId, stream);
      void refreshAudioDevices();

      const participantPath = `channels/${channelId}/voiceParticipants/${profile.userId}`;
      try {
        await setDoc(doc(db, 'channels', channelId, 'voiceParticipants', profile.userId), {
          participantId: profile.userId,
          channelId,
          displayName: sanitizeDisplayName(profile.displayName),
          photoURL: sanitizePhotoUrl(profile.photoURL),
          isMuted: isMutedRef.current,
          isDeafened: isDeafenedRef.current,
          isActive: true,
          joinedAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        });
      } catch (error) {
        stream.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
        handleFirestoreError(error, OperationType.WRITE, participantPath);
      }

      processedSignalsRef.current.clear();
      knownPeersRef.current.clear();
      activeChannelRef.current = channelId;
      setActiveVoiceChannelId(channelId);
      onVoiceStateChange?.(true);
    } catch (error) {
      const name = (error as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError('Microphone permission denied. Allow microphone access in your browser to speak.');
      } else if (name === 'NotFoundError') {
        setVoiceError('No microphone detected. Connect a mic and try again.');
      } else {
        setVoiceError(error instanceof Error ? error.message : 'Could not join voice room.');
      }
    } finally {
      setIsJoining(false);
    }
  }, [
    applyMicTrackState,
    attachAnalyser,
    channelId,
    leaveVoice,
    onVoiceStateChange,
    profile,
    refreshAudioDevices,
    selectedInputId,
  ]);

  // Switch active microphone input while in call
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
          if (sender) {
            void sender.replaceTrack(newTrack).catch(() => {});
          }
        });
        oldStream.getTracks().forEach((t) => t.stop());
      } catch {
        setVoiceError('Could not switch microphone device.');
      }
    },
    [applyMicTrackState, attachAnalyser]
  );

  // Sync mute/deafen status to Firestore
  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      const chan = activeChannelRef.current;
      const currentUid = profileRef.current?.userId;
      if (chan && currentUid) {
        void updateDoc(doc(db, 'channels', chan, 'voiceParticipants', currentUid), {
          isMuted: next,
          lastSeenAt: serverTimestamp(),
        }).catch(() => {});
      }
      return next;
    });
  }, []);

  const toggleDeafen = useCallback(() => {
    setIsDeafened((prev) => {
      const next = !prev;
      const chan = activeChannelRef.current;
      const currentUid = profileRef.current?.userId;
      if (chan && currentUid) {
        void updateDoc(doc(db, 'channels', chan, 'voiceParticipants', currentUid), {
          isDeafened: next,
          lastSeenAt: serverTimestamp(),
        }).catch(() => {});
      }
      return next;
    });
  }, []);

  const setPeerVolume = useCallback((peerId: string, volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPeerVolumes((prev) => ({ ...prev, [peerId]: clamped }));
  }, []);

  // Push-to-Talk Spacebar listener (only when not focused in a text input)
  useEffect(() => {
    if (!activeVoiceChannelId || !pushToTalk) {
      setPttActive(false);
      return;
    }

    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isEditable(e.target)) {
        e.preventDefault();
        setPttActive(true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setPttActive(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [activeVoiceChannelId, pushToTalk]);

  // Listen to active voice participants for the viewed channel
  useEffect(() => {
    if (!authReady || !uid || !channelId) {
      setVoiceParticipants([]);
      return;
    }
    const path = `channels/${channelId}/voiceParticipants`;
    const q = query(
      collection(db, 'channels', channelId, 'voiceParticipants'),
      where('channelId', '==', channelId),
      where('isActive', '==', true),
      limit(25)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const now = Date.now();
        const rows: VoiceParticipant[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as VoiceParticipant;
          const lastSeenMs = data.lastSeenAt?.toMillis?.() ?? now;
          if (now - lastSeenMs <= STALE_PARTICIPANT_MS || data.participantId === uid) {
            rows.push(data);
          }
        });
        rows.sort((a, b) => {
          const ta = a.joinedAt?.toMillis?.() ?? 0;
          const tb = b.joinedAt?.toMillis?.() ?? 0;
          return ta - tb;
        });
        setVoiceParticipants(rows);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [authReady, uid, channelId]);

  // Initiate WebRTC mesh offers deterministically (larger UID creates offer)
  useEffect(() => {
    if (!activeVoiceChannelId || !uid || activeVoiceChannelId !== channelId) return;

    const currentRemoteIds = new Set(
      voiceParticipants.map((p) => p.participantId).filter((id) => id !== uid)
    );

    // Close connections for peers who left
    peersRef.current.forEach((_pc, remoteId) => {
      if (!currentRemoteIds.has(remoteId)) {
        closePeer(remoteId);
      }
    });

    // Connect to new peers
    currentRemoteIds.forEach((remoteId) => {
      if (knownPeersRef.current.has(remoteId)) return;
      knownPeersRef.current.add(remoteId);

      // Deterministic glare avoidance: lexicographically larger UID initiates the offer
      if (uid > remoteId) {
        const pc = getOrCreatePeer(activeVoiceChannelId, remoteId);
        void (async () => {
          try {
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            if (offer.sdp) {
              await emitSignal(activeVoiceChannelId, remoteId, 'offer', { sdp: offer.sdp });
            }
          } catch (error) {
            console.warn('Failed creating WebRTC offer:', error);
            knownPeersRef.current.delete(remoteId);
          }
        })();
      }
    });

    // Allow reconnect if a peer left and later re-joins
    knownPeersRef.current.forEach((knownId) => {
      if (!currentRemoteIds.has(knownId)) {
        knownPeersRef.current.delete(knownId);
      }
    });
  }, [activeVoiceChannelId, channelId, closePeer, emitSignal, getOrCreatePeer, uid, voiceParticipants]);

  // Listen to directed WebRTC signaling messages while connected to voice
  useEffect(() => {
    if (!authReady || !uid || !activeVoiceChannelId) return;

    const sigPath = `channels/${activeVoiceChannelId}/signals`;
    const q = query(
      collection(db, 'channels', activeVoiceChannelId, 'signals'),
      where('channelId', '==', activeVoiceChannelId),
      where('toUid', '==', uid),
      limit(60)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const sigId = change.doc.id;
          if (processedSignalsRef.current.has(sigId)) return;
          processedSignalsRef.current.add(sigId);

          const data = { id: sigId, ...(change.doc.data() as Omit<VoiceSignal, 'id'>) };
          const deleteHandled = () => {
            void deleteDoc(
              doc(db, 'channels', activeVoiceChannelId, 'signals', sigId)
            ).catch(() => {});
          };

          void (async () => {
            try {
              if (data.type === 'offer' && data.sdp) {
                const pc = getOrCreatePeer(activeVoiceChannelId, data.fromUid);
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'offer', sdp: data.sdp })
                );
                await flushPendingIce(data.fromUid, pc);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                if (answer.sdp) {
                  await emitSignal(activeVoiceChannelId, data.fromUid, 'answer', {
                    sdp: answer.sdp,
                  });
                }
              } else if (data.type === 'answer' && data.sdp) {
                const pc = peersRef.current.get(data.fromUid);
                if (pc && pc.signalingState !== 'stable') {
                  await pc.setRemoteDescription(
                    new RTCSessionDescription({ type: 'answer', sdp: data.sdp })
                  );
                  await flushPendingIce(data.fromUid, pc);
                }
              } else if (data.type === 'candidate' && data.candidate) {
                const init: RTCIceCandidateInit = {
                  candidate: data.candidate,
                  sdpMid: data.sdpMid || undefined,
                  sdpMLineIndex: data.sdpMLineIndex >= 0 ? data.sdpMLineIndex : undefined,
                };
                const pc = peersRef.current.get(data.fromUid);
                if (pc && pc.remoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(init));
                } else {
                  const queue = pendingIceRef.current.get(data.fromUid) ?? [];
                  queue.push(init);
                  pendingIceRef.current.set(data.fromUid, queue);
                }
              } else if (data.type === 'hangup') {
                closePeer(data.fromUid);
                knownPeersRef.current.delete(data.fromUid);
              }
            } catch (error) {
              console.warn('WebRTC signal handling error:', data.type, error);
            } finally {
              deleteHandled();
            }
          })();
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, sigPath);
      }
    );

    return unsubscribe;
  }, [activeVoiceChannelId, authReady, closePeer, emitSignal, flushPendingIce, getOrCreatePeer, uid]);

  // Presence heartbeat + unload cleanup
  useEffect(() => {
    if (!activeVoiceChannelId || !uid) return;

    const timer = window.setInterval(() => {
      void updateDoc(doc(db, 'channels', activeVoiceChannelId, 'voiceParticipants', uid), {
        lastSeenAt: serverTimestamp(),
      }).catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);

    const handleBeforeUnload = () => {
      void deleteDoc(
        doc(db, 'channels', activeVoiceChannelId, 'voiceParticipants', uid)
      ).catch(() => {});
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [activeVoiceChannelId, uid]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      void leaveVoice();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    voiceParticipants,
    activeVoiceChannelId,
    isInVoiceThisChannel,
    isJoining,
    isMuted,
    isDeafened,
    pushToTalk,
    pttActive,
    voiceError,
    speakingIds,
    peerStatuses,
    peerVolumes,
    inputDevices,
    selectedInputId,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    setPushToTalk,
    setPeerVolume,
    switchInputDevice,
    clearVoiceError: () => setVoiceError(null),
  };
}
