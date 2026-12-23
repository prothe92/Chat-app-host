import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  STARTER_CHANNELS,
  type ReplyTarget,
  type UserProfile,
} from './types';
import {
  isValidChannelSlug,
  sanitizeDisplayName,
  sanitizePhotoUrl,
  sanitizeReplyPreview,
  slugifyChannel,
  VALIDATION,
} from './validation';

export async function createStarterChannels(uid: string): Promise<void> {
  for (const starter of STARTER_CHANNELS) {
    const path = `channels/${starter.channelId}`;
    try {
      const ref = doc(db, 'channels', starter.channelId);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          channelId: starter.channelId,
          name: starter.name,
          topic: starter.topic,
          createdBy: uid,
          isPublic: true,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function createPublicChannel(
  uid: string,
  rawName: string,
  rawTopic: string
): Promise<string> {
  const name = rawName.trim().slice(0, VALIDATION.CHANNEL_NAME_MAX);
  const slug = slugifyChannel(name);
  if (!name || !isValidChannelSlug(slug)) {
    throw new Error('Channel name must produce at least 2 letters or numbers.');
  }
  const topic = rawTopic.trim().slice(0, VALIDATION.CHANNEL_TOPIC_MAX);
  const path = `channels/${slug}`;
  try {
    const ref = doc(db, 'channels', slug);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      return slug;
    }
    await setDoc(ref, {
      channelId: slug,
      name,
      topic,
      createdBy: uid,
      isPublic: true,
      createdAt: serverTimestamp(),
    });
    return slug;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function sendMessage(
  channelId: string,
  profile: UserProfile,
  rawText: string,
  replyTo?: ReplyTarget | null
): Promise<void> {
  const text = rawText.trim().slice(0, VALIDATION.MESSAGE_TEXT_MAX);
  if (!text) return;
  const path = `channels/${channelId}/messages`;
  try {
    await addDoc(collection(db, 'channels', channelId, 'messages'), {
      channelId,
      senderId: profile.userId,
      senderName: sanitizeDisplayName(profile.displayName),
      senderPhoto: sanitizePhotoUrl(profile.photoURL),
      text,
      replyToId: replyTo ? replyTo.id.slice(0, VALIDATION.ID_MAX) : '',
      replySenderName: replyTo ? sanitizeDisplayName(replyTo.senderName) : '',
      replyPreview: replyTo ? sanitizeReplyPreview(replyTo.preview) : '',
      isPublic: true,
      isEdited: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function editMessage(
  channelId: string,
  messageId: string,
  rawText: string
): Promise<void> {
  const text = rawText.trim().slice(0, VALIDATION.MESSAGE_TEXT_MAX);
  if (!text) return;
  const path = `channels/${channelId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'channels', channelId, 'messages', messageId), {
      text,
      isEdited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMessage(
  channelId: string,
  messageId: string
): Promise<void> {
  const path = `channels/${channelId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'channels', channelId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
