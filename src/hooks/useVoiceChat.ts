import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ManualInvitePayload,
  PeerConnectionStatus,
  SignalEnvelope,
  UserProfile,
  VoiceParticipant,
} from '../lib/types';
import {
  decodeInviteCode,
  encodeInviteCode,
  sanitizeDisplayName,
} from '../lib/validation';

const BROADCAST_CHANNEL_NAME = 'openline-self-contained-v1';
const SPEAKING_THRESHOLD = 0.035;
const HEARTBEAT_MS = 10000;
const STALE_MS = 35000;

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

interface UseLocalMeshArgs {
  channelId: string | null;
  profile: UserProfile | null;
  onEnvelope: (env: SignalEnvelope) => void;
  onVoiceStateChange?: (inVoice: boolean) => void;
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function buildRtcConfig(useOptionalStun: boolean): RTCConfiguration {
  if (!useOptionalStun) {
    return { iceServers: [] };
  }
  return {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };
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
  const [speakingIds, setSpeakingIds] = useState<Set<string>>(new Set());
  const [peerStatuses, setPeerStatuses] = useState<Record<string, PeerConnectionStatus>>({});
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [inputDevices, setInputDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>('');
  const [connectedDataPeers, setConnectedDataPeers] = useState<string[]>([]);

  const uid = profile?.userId ?? null;
  const isInVoiceThisChannel =
    activeVoiceChannelId !== null && activeVoiceChannelId === channelId;

  const bcRef = useRef<BroadcastChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const dataChannelsRef = useRef<Map<string, RTCDataChannel>>(new Map());
  const pendingManualOfferRef = useRef<{ pc: RTCPeerConnection; channelId: string } | null>(null);
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, AnalyserNode>>(new Map());
  const analyserSourcesRef = useRef<Map<string, MediaStreamAudioSourceNode>>(new Map());
  const rafRef = useRef<number | null>(null);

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

  const syncDataPeerList = useCallback(() => {
    const openIds: string[] = [];
    dataChannelsRef.current.forEach((dc, id) => {
      if (dc.readyState === 'open') openIds.push(id);
    });
    setConnectedDataPeers(openIds);
  }, []);

  // Broadcast an envelope to other tabs (BroadcastChannel) AND directly paired WebRTC DataChannels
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
          // Ignore send failure on closing channel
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
      // Ignore enumeration errors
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

  // Voice activity loop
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

  const closePeer = useCallback(
    (peerId: string) => {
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
        syncDataPeerList();
      }
      const pc = peersRef.current.get(peerId);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.ondatachannel = null;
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
      knownPeersRef.current.delete(peerId);
      setPeerStatuses((prev) => {
        if (!(peerId in prev)) return prev;
        const copy = { ...prev };
        delete copy[peerId];
        return copy;
      });
    },
    [detachAnalyser, syncDataPeerList]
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
    (remoteId: string, dc: RTCDataChannel) => {
      dataChannelsRef.current.set(remoteId, dc);
      dc.onopen = () => {
        syncDataPeerList();
        const me = profileRef.current;
        const chan = activeChannelRef.current;
        if (me && chan) {
          const hello: SignalEnvelope = {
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
          };
          try {
            dc.send(JSON.stringify(hello));
          } catch {
            // Ignore
          }
        }
      };
      dc.onclose = () => {
        dataChannelsRef.current.delete(remoteId);
        syncDataPeerList();
      };
      dc.onmessage = (event) => {
        try {
          const env = JSON.parse(String(event.data)) as SignalEnvelope;
          handleIncomingRef.current(env, 'direct-peer');
        } catch {
          // Ignore malformed data message
        }
      };
    },
    [syncDataPeerList]
  );

  const getOrCreatePeer = useCallback(
    (targetChannelId: string, remoteId: string, useStun = false): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteId);
      if (existing && existing.connectionState !== 'closed') return existing;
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
        const [stream] = event.streams;
        if (stream) wireRemoteAudio(remoteId, stream);
      };

      pc.ondatachannel = (event) => {
        wireDataChannel(remoteId, event.channel);
      };

      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === 'connected') {
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connected' }));
        } else if (s === 'failed') {
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'failed' }));
        } else if (s === 'connecting' || s === 'new') {
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connecting' }));
        } else if (s === 'closed') {
          closePeer(remoteId);
        }
      };

      return pc;
    },
    [broadcastEnvelope, closePeer, wireDataChannel, wireRemoteAudio]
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
        setVoiceError('Microphone permission denied. Allow microphone access in your browser to speak.');
      } else if (name === 'NotFoundError') {
        setVoiceError('No microphone detected. Connect a microphone and try again.');
      } else {
        setVoiceError('Could not access microphone.');
      }
      return null;
    }
  }, [applyMicTrackState, attachAnalyser, refreshAudioDevices, selectedInputId]);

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

  const removeParticipant = useCallback((participantId: string) => {
    setVoiceParticipants((prev) => prev.filter((item) => item.participantId !== participantId));
  }, []);

  // Central handler for envelopes arriving over BroadcastChannel or direct RTCDataChannel
  const handleIncoming = useCallback(
    (env: SignalEnvelope, source: 'tab' | 'direct-peer') => {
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

      if (env.kind === 'voice:join') {
        if (me && env.participant.participantId === me.userId) return;
        upsertParticipant({ ...env.participant, transport: source, lastSeenAt: Date.now() });

        // Respond with our own presence if we are in the same voice room
        if (me && activeChannelRef.current === env.participant.channelId) {
          broadcastEnvelope({
            kind: 'voice:update',
            channelId: env.participant.channelId,
            participantId: me.userId,
            isMuted: isMutedRef.current,
            isDeafened: isDeafenedRef.current,
            lastSeenAt: Date.now(),
          });

          // Glare-free automatic offer initiation across tabs via BroadcastChannel
          if (
            source === 'tab' &&
            !knownPeersRef.current.has(env.participant.participantId) &&
            me.userId > env.participant.participantId
          ) {
            knownPeersRef.current.add(env.participant.participantId);
            const pc = getOrCreatePeer(env.participant.channelId, env.participant.participantId, false);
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
        removeParticipant(env.participantId);
        closePeer(env.participantId);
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
              closePeer(env.fromUid);
              removeParticipant(env.fromUid);
            }
          } catch (err) {
            console.warn('Local WebRTC signal error:', err);
          }
        })();
      }
    },
    [
      broadcastEnvelope,
      closePeer,
      flushPendingIce,
      getOrCreatePeer,
      removeParticipant,
      upsertParticipant,
    ]
  );

  const handleIncomingRef = useRef(handleIncoming);
  handleIncomingRef.current = handleIncoming;

  // Open BroadcastChannel for instant multi-tab sync
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    bcRef.current = bc;
    bc.onmessage = (event: MessageEvent<SignalEnvelope>) => {
      if (event.data && typeof event.data === 'object') {
        handleIncomingRef.current(event.data, 'tab');
      }
    };
    return () => {
      bc.close();
      bcRef.current = null;
    };
  }, []);

  // Announce ping when switching channels to discover speakers in other tabs
  useEffect(() => {
    if (!channelId || !uid) return;
    broadcastEnvelope({ kind: 'voice:ping', fromUid: uid, channelId });
  }, [broadcastEnvelope, channelId, uid]);

  // Prune stale participants periodically
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setVoiceParticipants((prev) =>
        prev.filter((p) => p.participantId === uid || now - p.lastSeenAt < STALE_MS)
      );
      const currentChan = activeChannelRef.current;
      if (currentChan && uid) {
        broadcastEnvelope({
          kind: 'voice:update',
          channelId: currentChan,
          participantId: uid,
          isMuted: isMutedRef.current,
          isDeafened: isDeafenedRef.current,
          lastSeenAt: now,
        });
      }
    }, HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [broadcastEnvelope, uid]);

  const leaveVoice = useCallback(async () => {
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

    Array.from(peersRef.current.keys()).forEach((id) => closePeer(id));
    pendingManualOfferRef.current = null;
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
    setPttActive(false);
    setSpeakingIds(new Set());
    if (currentUid) removeParticipant(currentUid);
    onVoiceStateChange?.(false);
  }, [broadcastEnvelope, closePeer, detachAnalyser, onVoiceStateChange, removeParticipant]);

  const joinVoice = useCallback(async () => {
    if (!channelId || !profile) return;
    setVoiceError(null);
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

  // Manual copy-paste WebRTC Offer creation (for pairing two separate devices with zero servers!)
  const createPeerInvite = useCallback(
    async (useOptionalStun: boolean): Promise<string> => {
      if (!channelId || !profile) throw new Error('Enter a channel first.');
      setVoiceError(null);
      const stream = await ensureLocalMic();
      if (!stream) throw new Error('Microphone permission is required for voice pairing.');

      const pc = new RTCPeerConnection(buildRtcConfig(useOptionalStun));
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      const dc = pc.createDataChannel('openline-chat');
      const tempKey = `pending_${Date.now()}`;
      wireDataChannel(tempKey, dc);

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (remoteStream) wireRemoteAudio(tempKey, remoteStream);
      };

      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, 2500);

      pendingManualOfferRef.current = { pc, channelId };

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

      const payload: ManualInvitePayload = {
        v: 1,
        mode: 'offer',
        senderId: profile.userId,
        senderName: sanitizeDisplayName(profile.displayName),
        channelId,
        sdp: pc.localDescription as RTCSessionDescriptionInit,
      };
      return encodeInviteCode(payload);
    },
    [channelId, ensureLocalMic, onVoiceStateChange, profile, upsertParticipant, wireDataChannel, wireRemoteAudio]
  );

  // Manual accept Offer code -> returns Answer code
  const acceptPeerInvite = useCallback(
    async (rawOfferCode: string, useOptionalStun: boolean): Promise<string> => {
      if (!channelId || !profile) throw new Error('Enter a channel first.');
      const decoded = decodeInviteCode<ManualInvitePayload>(rawOfferCode);
      if (!decoded || decoded.v !== 1 || decoded.mode !== 'offer' || !decoded.sdp) {
        throw new Error('Invalid invite code. Paste the full Offer code created by your peer.');
      }

      setVoiceError(null);
      const stream = await ensureLocalMic();
      if (!stream) throw new Error('Microphone permission is required for voice pairing.');

      const remoteId = decoded.senderId;
      const pc = getOrCreatePeer(channelId, remoteId, useOptionalStun);
      await pc.setRemoteDescription(new RTCSessionDescription(decoded.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGathering(pc, 2500);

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
      upsertParticipant({
        participantId: remoteId,
        channelId,
        displayName: sanitizeDisplayName(decoded.senderName),
        isMuted: false,
        isDeafened: false,
        joinedAt: Date.now(),
        lastSeenAt: Date.now(),
        transport: 'direct-peer',
      });
      onVoiceStateChange?.(true);

      const response: ManualInvitePayload = {
        v: 1,
        mode: 'answer',
        senderId: profile.userId,
        senderName: sanitizeDisplayName(profile.displayName),
        channelId,
        sdp: pc.localDescription as RTCSessionDescriptionInit,
      };
      return encodeInviteCode(response);
    },
    [channelId, ensureLocalMic, getOrCreatePeer, onVoiceStateChange, profile, upsertParticipant]
  );

  // Complete pairing with Answer code
  const completePeerInvite = useCallback(
    async (rawAnswerCode: string): Promise<string> => {
      const pending = pendingManualOfferRef.current;
      if (!pending) {
        throw new Error('Create an invite code first before pasting an answer code.');
      }
      const decoded = decodeInviteCode<ManualInvitePayload>(rawAnswerCode);
      if (!decoded || decoded.v !== 1 || decoded.mode !== 'answer' || !decoded.sdp) {
        throw new Error('Invalid answer code. Paste the full Answer code sent back by your peer.');
      }

      const { pc, channelId: targetChan } = pending;
      const remoteId = decoded.senderId;

      // Promote pending temporary peer entries to the peer's real ID
      peersRef.current.set(remoteId, pc);
      for (const [k, dc] of Array.from(dataChannelsRef.current.entries())) {
        if (k.startsWith('pending_')) {
          dataChannelsRef.current.delete(k);
          wireDataChannel(remoteId, dc);
        }
      }
      for (const [k, el] of Array.from(remoteAudiosRef.current.entries())) {
        if (k.startsWith('pending_')) {
          remoteAudiosRef.current.delete(k);
          remoteAudiosRef.current.set(remoteId, el);
        }
      }
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === 'connected') {
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'connected' }));
        } else if (s === 'failed') {
          setPeerStatuses((prev) => ({ ...prev, [remoteId]: 'failed' }));
        } else if (s === 'closed') {
          closePeer(remoteId);
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(decoded.sdp));
      pendingManualOfferRef.current = null;
      syncDataPeerList();

      upsertParticipant({
        participantId: remoteId,
        channelId: targetChan,
        displayName: sanitizeDisplayName(decoded.senderName),
        isMuted: false,
        isDeafened: false,
        joinedAt: Date.now(),
        lastSeenAt: Date.now(),
        transport: 'direct-peer',
      });

      return sanitizeDisplayName(decoded.senderName);
    },
    [closePeer, syncDataPeerList, upsertParticipant, wireDataChannel]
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

  // Cleanup on unload / unmount
  useEffect(() => {
    const onUnload = () => {
      const chan = activeChannelRef.current;
      const currentUid = profileRef.current?.userId;
      if (chan && currentUid) {
        broadcastEnvelope({ kind: 'voice:leave', channelId: chan, participantId: currentUid });
      }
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
    speakingIds,
    peerStatuses,
    peerVolumes,
    inputDevices,
    selectedInputId,
    connectedDataPeers,
    broadcastEnvelope,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleDeafen,
    setPushToTalk,
    setPeerVolume,
    switchInputDevice,
    createPeerInvite,
    acceptPeerInvite,
    completePeerInvite,
    clearVoiceError: () => setVoiceError(null),
  };
}
