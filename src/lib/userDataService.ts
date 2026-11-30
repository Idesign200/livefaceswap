import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { detectDeviceProfile } from './deviceProfile';
import {
  FaceReferenceItem,
  StudioSettings,
  UsageStats,
  VideoRecordingItem,
} from '../types/studio';

const initialProfile = detectDeviceProfile();

export const DEFAULT_SETTINGS: StudioSettings = {
  preferredCameraId: '',
  preferredMicId: '',
  cameraFacing: 'user',
  resolution: initialProfile.recommendedResolution,
  frameRate: initialProfile.recommendedFrameRate,
  processingQuality: initialProfile.recommendedQuality,
  studioMode: 'full-human',
  darkMode: true,
  blendingStrength: 88,
  faceAlignment: 50,
  lightingAdaptation: 78,
  inferenceEndpoint: '',
  engineMode: 'webgl-landmarks',
  showPoseOverlay: false,
};

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: (user.email || 'user@facestudio.local').slice(0, 254),
        displayName: (user.displayName || user.email?.split('@')[0] || 'Studio User').slice(0, 100),
        ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileDisplay(
  user: User,
  displayName: string
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      displayName: displayName.trim().slice(0, 100) || 'Studio User',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserSettings(userId: string): Promise<StudioSettings | null> {
  const path = `users/${userId}/settings/preferences`;
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'settings', 'preferences'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      preferredCameraId: typeof d.preferredCameraId === 'string' ? d.preferredCameraId : '',
      preferredMicId: typeof d.preferredMicId === 'string' ? d.preferredMicId : '',
      cameraFacing: d.cameraFacing === 'environment' ? 'environment' : 'user',
      resolution: d.resolution || initialProfile.recommendedResolution,
      frameRate: typeof d.frameRate === 'number' ? d.frameRate : initialProfile.recommendedFrameRate,
      processingQuality: d.processingQuality || initialProfile.recommendedQuality,
      studioMode: d.studioMode === 'face-swap' ? 'face-swap' : 'full-human',
      darkMode: typeof d.darkMode === 'boolean' ? d.darkMode : true,
      blendingStrength: typeof d.blendingStrength === 'number' ? d.blendingStrength : 88,
      faceAlignment: typeof d.faceAlignment === 'number' ? d.faceAlignment : 50,
      lightingAdaptation: typeof d.lightingAdaptation === 'number' ? d.lightingAdaptation : 78,
      inferenceEndpoint: typeof d.inferenceEndpoint === 'string' ? d.inferenceEndpoint : '',
      engineMode: d.inferenceEndpoint ? 'remote-onnx' : 'webgl-landmarks',
      showPoseOverlay: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserSettings(
  user: User,
  settings: StudioSettings
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/settings/preferences`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'settings', 'preferences'), {
      ownerId: user.uid,
      preferredCameraId: (settings.preferredCameraId || '').slice(0, 256),
      preferredMicId: (settings.preferredMicId || '').slice(0, 256),
      cameraFacing: settings.cameraFacing === 'environment' ? 'environment' : 'user',
      resolution: settings.resolution,
      frameRate: Math.min(60, Math.max(15, settings.frameRate)),
      processingQuality: settings.processingQuality,
      studioMode: settings.studioMode,
      darkMode: Boolean(settings.darkMode),
      blendingStrength: Math.min(100, Math.max(0, settings.blendingStrength)),
      faceAlignment: Math.min(100, Math.max(0, settings.faceAlignment)),
      lightingAdaptation: Math.min(100, Math.max(0, settings.lightingAdaptation)),
      inferenceEndpoint: (settings.inferenceEndpoint || '').slice(0, 512),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserFaces(userId: string): Promise<FaceReferenceItem[]> {
  const path = `users/${userId}/faces`;
  try {
    const q = query(
      collection(db, 'users', userId, 'faces'),
      where('ownerId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: data.ownerId,
        name: data.name,
        imageDataUrl: data.imageDataUrl,
        mimeType: data.mimeType,
        width: data.width,
        height: data.height,
        qualityScore: data.qualityScore,
        framingType: data.framingType || 'face',
        angle: data.angle || 'front',
        subjectGroupId: data.subjectGroupId || undefined,
        consentConfirmed: data.consentConfirmed,
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserFace(
  user: User,
  face: Omit<FaceReferenceItem, 'createdAtMs' | 'updatedAtMs'>
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/faces/${face.id}`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'faces', face.id), {
      ownerId: user.uid,
      name: face.name.trim().slice(0, 80),
      imageDataUrl: face.imageDataUrl.slice(0, 900000),
      mimeType: face.mimeType,
      width: Math.min(4096, Math.max(32, Math.round(face.width))),
      height: Math.min(4096, Math.max(32, Math.round(face.height))),
      qualityScore: Math.min(100, Math.max(0, Math.round(face.qualityScore))),
      framingType: face.framingType,
      angle: face.angle,
      ...(face.subjectGroupId ? { subjectGroupId: face.subjectGroupId.slice(0, 128) } : {}),
      consentConfirmed: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameUserFace(
  user: User,
  faceId: string,
  newName: string
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/faces/${faceId}`;
  try {
    await updateDoc(doc(db, 'users', user.uid, 'faces', faceId), {
      name: newName.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserFace(user: User, faceId: string): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/faces/${faceId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'faces', faceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserRecordingsMeta(
  userId: string
): Promise<VideoRecordingItem[]> {
  const path = `users/${userId}/recordings`;
  try {
    const q = query(
      collection(db, 'users', userId, 'recordings'),
      where('ownerId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: data.ownerId,
        title: data.title,
        durationMs: data.durationMs,
        resolution: data.resolution,
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        faceReferenceName: data.faceReferenceName,
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserRecordingMeta(
  user: User,
  rec: Omit<VideoRecordingItem, 'createdAtMs' | 'hasLocalBlob'>
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/recordings/${rec.id}`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'recordings', rec.id), {
      ownerId: user.uid,
      title: rec.title.trim().slice(0, 120),
      durationMs: Math.max(0, Math.round(rec.durationMs)),
      resolution: rec.resolution,
      mimeType: rec.mimeType.slice(0, 80),
      sizeBytes: Math.max(0, Math.round(rec.sizeBytes)),
      faceReferenceName: rec.faceReferenceName.trim().slice(0, 80) || 'Reference Face',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserRecordingMeta(
  user: User,
  recordingId: string
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/recordings/${recordingId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'recordings', recordingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserUsageStats(userId: string): Promise<UsageStats | null> {
  const path = `users/${userId}/stats/summary`;
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'stats', 'summary'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      totalSwapsStarted: d.totalSwapsStarted || 0,
      totalRecordingSeconds: d.totalRecordingSeconds || 0,
      totalFacesUploaded: d.totalFacesUploaded || 0,
      lastActiveAtMs: toMillis(d.lastActiveAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserUsageStats(
  user: User,
  stats: UsageStats
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}/stats/summary`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'stats', 'summary'), {
      ownerId: user.uid,
      totalSwapsStarted: Math.max(0, Math.round(stats.totalSwapsStarted)),
      totalRecordingSeconds: Math.max(0, Math.round(stats.totalRecordingSeconds)),
      totalFacesUploaded: Math.max(0, Math.round(stats.totalFacesUploaded)),
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
