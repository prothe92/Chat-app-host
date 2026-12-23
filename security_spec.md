# Openline Security Specification

## 1. Data Invariants
- No PII (email, phone, physical address) is ever stored in any Firestore document.
- Every write requires an authenticated user with `email_verified == true`.
- Every `list` query rule explicitly evaluates `resource.data` (`isPublic == true`, `isActive == true`, or `toUid == request.auth.uid` / `userId == request.auth.uid`).
- Document IDs are validated with strict regex and length bounds (`isValidId`, `isValidSlug`).
- Every message, voice participant, and WebRTC signal requires its parent channel to exist via `exists()`.
- Timestamps (`createdAt`, `updatedAt`, `joinedAt`, `lastSeenAt`) are strictly locked to `request.time`.
- WebRTC signaling envelopes are immutable and readable only by `fromUid` or `toUid`.

## 2. The Dirty Dozen Adversarial Payloads
1. **Identity Spoofing on Message**: `senderId` set to another user's UID -> rejected (`incoming().senderId == request.auth.uid`).
2. **Shadow Field Injection on User**: Extra field `isAdmin: true` -> rejected (`keys().hasOnly(...)`).
3. **Unverified Email Write**: `email_verified: false` creating a message -> rejected (`isVerified()`).
4. **Channel ID Poisoning**: Document ID of 200 chars or invalid characters -> rejected (`isValidSlug`).
5. **Client Timestamp Forgery**: `createdAt` set to past/future timestamp -> rejected (`incoming().createdAt == request.time`).
6. **Cross-Channel Message Injection**: `channelId` field differs from URL wildcard -> rejected (`incoming().channelId == channelId`).
7. **Orphaned Message Creation**: Sending a message to a non-existent channel -> rejected (`exists(...)`).
8. **Message Author Hijack Update**: Editing someone else's message -> rejected (`existing().senderId == request.auth.uid`).
9. **Private Flag Evasion on Channel**: Creating a channel with `isPublic: false` -> rejected (`incoming().isPublic == true`).
10. **Voice Presence Impersonation**: Writing `voiceParticipants/{otherUid}` -> rejected (`participantId == request.auth.uid`).
11. **WebRTC Signal Eavesdropping**: Listing signals addressed to another peer -> rejected (`resource.data.toUid == request.auth.uid`).
12. **Value Poisoning (Oversized SDP / Text)**: Message text > 2000 chars or SDP > 16000 chars -> rejected (`size()` bounds).
