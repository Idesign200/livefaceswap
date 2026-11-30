import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { AccountView } from './components/AccountView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FaceLibraryView } from './components/FaceLibraryView';
import { FaceUploadModal } from './components/FaceUploadModal';
import { LiveStudioView } from './components/LiveStudioView';
import { OverviewView } from './components/OverviewView';
import { RecordingStudioView } from './components/RecordingStudioView';
import { SettingsView } from './components/SettingsView';
import { StudioSidebar } from './components/StudioSidebar';
import { StudioTopBar } from './components/StudioTopBar';
import { VirtualCameraView } from './components/VirtualCameraView';
import { FaceSwapEngine } from './engine/FaceSwapEngine';
import { detectDeviceProfile } from './lib/deviceProfile';
import { auth, testFirestoreConnection } from './lib/firebase';
import {
  clearAllLocalSessionData,
  deleteRecordingBlob,
  listLocalRecordings,
  saveRecordingBlob,
} from './lib/recordingStore';
import { BUILT_IN_SAMPLE_FACES } from './lib/sampleAssets';
import {
  createUserFace,
  createUserRecordingMeta,
  DEFAULT_SETTINGS,
  deleteUserFace,
  deleteUserRecordingMeta,
  ensureUserProfile,
  loadUserFaces,
  loadUserRecordingsMeta,
  loadUserSettings,
  loadUserUsageStats,
  renameUserFace,
  saveUserSettings,
  saveUserUsageStats,
} from './lib/userDataService';
import {
  BackendCapabilities,
  FaceReferenceItem,
  FramingType,
  PreviewCompareMode,
  ResolutionPreset,
  StudioMode,
  StudioSettings,
  StudioView,
  SubjectAngle,
  TelemetrySnapshot,
  UsageStats,
  VideoRecordingItem,
} from './types/studio';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  fps: 0,
  latencyMs: 0,
  p95LatencyMs: 0,
  faceDetected: false,
  trackingConfidence: 0,
  headYawDeg: 0,
  headPitchDeg: 0,
  headRollDeg: 0,
  blinkLeft: 0,
  blinkRight: 0,
  jawOpen: 0,
  smileScore: 0,
  poseDetected: false,
  poseKeypointCount: 0,
  handsDetectedCount: 0,
  segmentationActive: false,
  backgroundPreservedPct: 100,
  activeReferenceAngle: 'front',
  backendLabel: 'Initializing Holistic MediaPipe + WebGL2...',
  recommendedScale: 1,
  droppedFrames: 0,
  visibleBodyZones: [],
  outputWidth: 1280,
  outputHeight: 720,
};

const RESOLUTION_MAP: Record<ResolutionPreset, { width: number; height: number }> = {
  '480p': { width: 854, height: 480 },
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
};

function detectSupportedRecordingFormats(): string[] {
  if (typeof MediaRecorder === 'undefined') return ['video/webm'];
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  const supported = candidates.filter((mime) => {
    try {
      return MediaRecorder.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
  return supported.length > 0 ? supported : ['video/webm'];
}

function StudioApp() {
  const [activeView, setActiveView] = useState<StudioView>('overview');
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authRefreshTick, setAuthRefreshTick] = useState(0);

  const deviceProfile = useMemo(() => detectDeviceProfile(), []);
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [userFaces, setUserFaces] = useState<FaceReferenceItem[]>([]);
  const [selectedFaceId, setSelectedFaceId] = useState<string>(BUILT_IN_SAMPLE_FACES[0].id);
  const [recordings, setRecordings] = useState<VideoRecordingItem[]>([]);
  const [usageStats, setUsageStats] = useState<UsageStats>({
    totalSwapsStarted: 0,
    totalRecordingSeconds: 0,
    totalFacesUploaded: 0,
    lastActiveAtMs: Date.now(),
  });
  const [backendCapabilities, setBackendCapabilities] = useState<BackendCapabilities | null>(null);

  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  // Media devices & stream state (Camera off by default)
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [swapActive, setSwapActive] = useState(false);
  const [swapPaused, setSwapPaused] = useState(false);
  const [compareMode, setCompareMode] = useState<PreviewCompareMode>('swapped');

  const [aiModelReady, setAiModelReady] = useState(false);
  const [aiModelError, setAiModelError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);

  // Recording state
  const supportedMimeTypes = useMemo(() => detectSupportedRecordingFormats(), []);
  const [selectedFormatMime, setSelectedFormatMime] = useState<string>(
    supportedMimeTypes[0]
  );
  const [recordingActive, setRecordingActive] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);

  // Persistent engine, webcam video, WebGL2 canvas, worker, and recorder refs
  const engineRef = useRef<FaceSwapEngine | null>(null);
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const masterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const [processedStream, setProcessedStream] = useState<MediaStream | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const workerMetricsRef = useRef({
    fps: 0,
    p95LatencyMs: 0,
    recommendedScale: 1,
    droppedFrames: 0,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingMicStreamRef = useRef<MediaStream | null>(null);
  const recordingStartTsRef = useRef<number>(0);
  const recordingAccumulatedMsRef = useRef<number>(0);

  const allFaces = useMemo(
    () => [...userFaces, ...BUILT_IN_SAMPLE_FACES],
    [userFaces]
  );

  const selectedFace = useMemo(
    () => allFaces.find((f) => f.id === selectedFaceId) || allFaces[0] || null,
    [allFaces, selectedFaceId]
  );

  // Create persistent off-DOM canvas + engine once
  if (!masterCanvasRef.current && typeof document !== 'undefined') {
    masterCanvasRef.current = document.createElement('canvas');
  }
  if (!engineRef.current) {
    engineRef.current = new FaceSwapEngine();
  }

  // Sync Tailwind dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.darkMode]);

  const fetchBackendCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/inference/capabilities');
      if (res.ok) {
        const data = (await res.json()) as BackendCapabilities;
        setBackendCapabilities(data);
      }
    } catch {
      // Offline / static fallback
    }
  }, []);

  // Initialize Holistic MediaPipe AI models, backend capabilities, Web Worker & Firestore check
  useEffect(() => {
    void testFirestoreConnection();
    void fetchBackendCapabilities();

    const engine = engineRef.current!;
    engine
      .initialize()
      .then(() => {
        setAiModelReady(true);
        setTelemetry((prev) => ({ ...prev, backendLabel: engine.getBackendLabel() }));
      })
      .catch((err) => {
        setAiModelError(
          err instanceof Error
            ? `AI Model Load Error: ${err.message}`
            : 'Failed to load holistic AI vision models.'
        );
      });

    const worker = new Worker(new URL('./workers/telemetryWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (e) => {
      if (e.data?.type === 'telemetry-update') {
        workerMetricsRef.current = {
          fps: e.data.fps,
          p95LatencyMs: e.data.p95LatencyMs,
          recommendedScale: e.data.recommendedScale,
          droppedFrames: e.data.droppedFrames,
        };
      }
    };
    workerRef.current = worker;

    return () => {
      worker.terminate();
      engine.dispose();
    };
  }, [fetchBackendCapabilities]);

  // Enumerate cameras & microphones
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameraDevices(devices.filter((d) => d.kind === 'videoinput'));
      setMicDevices(devices.filter((d) => d.kind === 'audioinput'));
    } catch {
      // Ignore enumeration errors prior to permission
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  // Auth listener & private Firestore sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);

      const ownerKey = nextUser?.uid || 'guest';
      const localRecs = await listLocalRecordings(ownerKey);
      const localItems: VideoRecordingItem[] = localRecs.map((r) => ({
        id: r.id,
        ownerId: r.ownerId,
        title: r.title,
        durationMs: r.durationMs,
        resolution: r.resolution,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        faceReferenceName: r.faceReferenceName,
        createdAtMs: r.createdAtMs,
        hasLocalBlob: true,
      }));

      if (nextUser) {
        try {
          if (nextUser.emailVerified) {
            await ensureUserProfile(nextUser);
          }
          const [loadedSettings, loadedFaces, loadedRecMeta, loadedStats] =
            await Promise.all([
              loadUserSettings(nextUser.uid),
              loadUserFaces(nextUser.uid),
              loadUserRecordingsMeta(nextUser.uid),
              loadUserUsageStats(nextUser.uid),
            ]);

          if (loadedSettings) setSettings(loadedSettings);
          setUserFaces(loadedFaces);
          if (loadedFaces.length > 0) {
            setSelectedFaceId(loadedFaces[0].id);
          }

          const localIds = new Set(localItems.map((i) => i.id));
          const merged = [
            ...localItems,
            ...loadedRecMeta.filter((m) => !localIds.has(m.id)),
          ].sort((a, b) => b.createdAtMs - a.createdAtMs);
          setRecordings(merged);

          if (loadedStats) setUsageStats(loadedStats);
        } catch (err) {
          console.error('Failed to sync user studio data:', err);
          setRecordings(localItems);
        }
      } else {
        setUserFaces([]);
        setRecordings(localItems);
      }
    });

    return () => unsub();
  }, [authRefreshTick]);

  // Prepare selected subject group (including multi-angle peers sharing subjectGroupId)
  useEffect(() => {
    if (!aiModelReady || !selectedFace || !engineRef.current) return;
    let cancelled = false;
    const groupKey = selectedFace.subjectGroupId;
    const groupItems = groupKey
      ? allFaces.filter((f) => f.subjectGroupId === groupKey)
      : [selectedFace];

    engineRef.current
      .prepareSubjectGroup(selectedFace, groupItems)
      .catch((err) => {
        if (!cancelled) {
          setAiModelError(
            err instanceof Error ? err.message : 'Failed to prepare reference subject.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [aiModelReady, selectedFace, allFaces]);

  // Persist settings updates to Firestore (debounced)
  const settingsTimerRef = useRef<number | null>(null);
  const handleUpdateSettings = useCallback(
    (patch: Partial<StudioSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (user && user.emailVerified) {
          if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
          settingsTimerRef.current = window.setTimeout(() => {
            void saveUserSettings(user, next);
          }, 400);
        }
        return next;
      });
    },
    [user]
  );

  const handleResetBackgroundPlate = useCallback(() => {
    engineRef.current?.resetCleanBackgroundPlate();
  }, []);

  // Start Webcam (Explicit user trigger only)
  const handleStartCamera = useCallback(async (): Promise<boolean> => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Browser does not support MediaDevices camera capture. Use Chrome on macOS.'
      );
      return false;
    }

    try {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      }

      const dims = RESOLUTION_MAP[settings.resolution];
      const videoConstraints: MediaTrackConstraints = {
        width: { ideal: dims.width },
        height: { ideal: dims.height },
        frameRate: { ideal: settings.frameRate },
        ...(settings.preferredCameraId
          ? { deviceId: { exact: settings.preferredCameraId } }
          : { facingMode: { ideal: settings.cameraFacing } }),
      };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false,
      });

      cameraStreamRef.current = stream;

      if (!sourceVideoRef.current) {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        sourceVideoRef.current = v;
      }
      sourceVideoRef.current.srcObject = stream;
      await sourceVideoRef.current.play();

      engineRef.current?.resetCleanBackgroundPlate();

      if (masterCanvasRef.current) {
        const vw = sourceVideoRef.current.videoWidth || dims.width;
        const vh = sourceVideoRef.current.videoHeight || dims.height;
        masterCanvasRef.current.width = vw;
        masterCanvasRef.current.height = vh;
        const outStream = masterCanvasRef.current.captureStream(settings.frameRate);
        setProcessedStream(outStream);
      }

      setCameraActive(true);
      await refreshDevices();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('NotAllowedError') || msg.includes('Permission')) {
        setCameraError(
          'Camera permission denied. Allow camera access in your browser site settings and device Privacy Settings.'
        );
      } else if (msg.includes('NotFoundError') || msg.includes('Requested device')) {
        setCameraError('No compatible camera detected. Check your device camera connection.');
      } else {
        setCameraError(`Unable to start camera: ${msg}`);
      }
      setCameraActive(false);
      return false;
    }
  }, [
    settings.resolution,
    settings.frameRate,
    settings.preferredCameraId,
    settings.cameraFacing,
    refreshDevices,
  ]);

  const handleStopCamera = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (sourceVideoRef.current) {
      sourceVideoRef.current.srcObject = null;
    }
    setProcessedStream(null);
    setCameraActive(false);
    setSwapActive(false);
    setSwapPaused(false);
  }, []);

  const handleFlipCamera = useCallback(() => {
    handleUpdateSettings({
      cameraFacing: settings.cameraFacing === 'user' ? 'environment' : 'user',
      preferredCameraId: '',
    });
  }, [handleUpdateSettings, settings.cameraFacing]);

  // Restart camera automatically if device/facing/resolution changes while camera is live
  const prevCamCfgRef = useRef(
    `${settings.preferredCameraId}|${settings.cameraFacing}|${settings.resolution}|${settings.frameRate}`
  );
  useEffect(() => {
    const key = `${settings.preferredCameraId}|${settings.cameraFacing}|${settings.resolution}|${settings.frameRate}`;
    if (key !== prevCamCfgRef.current) {
      prevCamCfgRef.current = key;
      if (cameraActive) {
        void handleStartCamera();
      }
    }
  }, [
    settings.preferredCameraId,
    settings.cameraFacing,
    settings.resolution,
    settings.frameRate,
    cameraActive,
    handleStartCamera,
  ]);

  // Persistent real-time WebGL2 + Holistic MediaPipe processing loop
  useEffect(() => {
    if (!cameraActive) return;

    let rafId = 0;
    let lastUiCommit = 0;

    const tick = () => {
      const video = sourceVideoRef.current;
      const canvas = masterCanvasRef.current;
      const engine = engineRef.current;

      if (video && canvas && engine && video.readyState >= 2) {
        if (swapActive && !swapPaused && aiModelReady) {
          const frameSnap = engine.processLiveFrame(video, canvas, {
            studioMode: settings.studioMode,
            blendingStrength: settings.blendingStrength,
            faceAlignment: settings.faceAlignment,
            lightingAdaptation: settings.lightingAdaptation,
            compareMode,
            qualityMode: settings.processingQuality,
            engineMode: settings.engineMode,
            inferenceEndpoint: settings.inferenceEndpoint,
            showPoseOverlay: settings.showPoseOverlay,
          });

          const now = performance.now();
          workerRef.current?.postMessage({
            type: 'frame-metric',
            latencyMs: frameSnap.latencyMs,
            timestamp: now,
            targetFps: settings.frameRate,
            qualityMode: settings.processingQuality,
          });

          if (now - lastUiCommit > 160) {
            lastUiCommit = now;
            setTelemetry({
              ...frameSnap,
              fps: workerMetricsRef.current.fps,
              p95LatencyMs: workerMetricsRef.current.p95LatencyMs,
              recommendedScale: workerMetricsRef.current.recommendedScale,
              droppedFrames: workerMetricsRef.current.droppedFrames,
            });
          }
        } else {
          const t0 = performance.now();
          engine.renderPassThroughFrame(video, canvas);
          const dt = performance.now() - t0;
          const now = performance.now();
          workerRef.current?.postMessage({
            type: 'frame-metric',
            latencyMs: dt,
            timestamp: now,
            targetFps: settings.frameRate,
            qualityMode: settings.processingQuality,
          });
          if (now - lastUiCommit > 200) {
            lastUiCommit = now;
            setTelemetry((prev) => ({
              ...prev,
              fps: workerMetricsRef.current.fps,
              latencyMs: dt,
              faceDetected: false,
              poseDetected: false,
              outputWidth: canvas.width,
              outputHeight: canvas.height,
            }));
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    cameraActive,
    swapActive,
    swapPaused,
    aiModelReady,
    compareMode,
    settings.studioMode,
    settings.blendingStrength,
    settings.faceAlignment,
    settings.lightingAdaptation,
    settings.processingQuality,
    settings.engineMode,
    settings.inferenceEndpoint,
    settings.showPoseOverlay,
    settings.frameRate,
  ]);

  // Start Replacement / Swap (activates camera first if off)
  const handleStartSwap = useCallback(
    async (modeOverride?: StudioMode) => {
      setAiModelError(null);
      if (modeOverride) {
        handleUpdateSettings({ studioMode: modeOverride });
      }
      if (!cameraActive) {
        const ok = await handleStartCamera();
        if (!ok) return;
      }
      if (!selectedFace) {
        setAiModelError('Upload or select a reference subject first.');
        return;
      }
      setSwapActive(true);
      setSwapPaused(false);
      setActiveView('live-studio');

      setUsageStats((prev) => {
        const next: UsageStats = {
          ...prev,
          totalSwapsStarted: prev.totalSwapsStarted + 1,
          lastActiveAtMs: Date.now(),
        };
        if (user && user.emailVerified) {
          void saveUserUsageStats(user, next);
        }
        return next;
      });
    },
    [cameraActive, handleStartCamera, handleUpdateSettings, selectedFace, user]
  );

  // Recording Controls
  useEffect(() => {
    if (!recordingActive || recordingPaused) return;
    const interval = window.setInterval(() => {
      const delta = Date.now() - recordingStartTsRef.current;
      setRecordingElapsedMs(recordingAccumulatedMsRef.current + delta);
    }, 100);
    return () => window.clearInterval(interval);
  }, [recordingActive, recordingPaused]);

  const handleStartRecording = useCallback(async () => {
    if (!masterCanvasRef.current || !cameraActive) return;

    try {
      const canvasStream = masterCanvasRef.current.captureStream(settings.frameRate);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      if (settings.preferredMicId !== 'none') {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: settings.preferredMicId
              ? { deviceId: { exact: settings.preferredMicId } }
              : true,
            video: false,
          });
          recordingMicStreamRef.current = micStream;
          micStream.getAudioTracks().forEach((t) => tracks.push(t));
        } catch {
          // Proceed video-only if microphone permission declined
        }
      }

      const combinedStream = new MediaStream(tracks);
      const mimeType = MediaRecorder.isTypeSupported(selectedFormatMime)
        ? selectedFormatMime
        : 'video/webm';

      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: settings.resolution === '1080p' ? 6_000_000 : 3_200_000,
      });

      recordedChunksRef.current = [];
      recordingAccumulatedMsRef.current = 0;
      recordingStartTsRef.current = Date.now();
      setRecordingElapsedMs(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const finalDuration =
          recordingAccumulatedMsRef.current +
          (recordingPaused ? 0 : Date.now() - recordingStartTsRef.current);

        recordingMicStreamRef.current?.getTracks().forEach((t) => t.stop());
        recordingMicStreamRef.current = null;

        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const ownerKey = user?.uid || 'guest';
        const recId = `rec_${Date.now()}`;
        const faceLabel = selectedFace?.name || 'Reference Subject';
        const prefix = settings.studioMode === 'full-human' ? 'Human' : 'Face';
        const title = `${prefix} · ${faceLabel.slice(0, 32)} · ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`;

        await saveRecordingBlob({
          id: recId,
          ownerId: ownerKey,
          title,
          durationMs: finalDuration,
          resolution: settings.resolution,
          mimeType,
          sizeBytes: blob.size,
          faceReferenceName: faceLabel,
          createdAtMs: Date.now(),
          blob,
        });

        const item: VideoRecordingItem = {
          id: recId,
          ownerId: ownerKey,
          title,
          durationMs: finalDuration,
          resolution: settings.resolution,
          mimeType,
          sizeBytes: blob.size,
          faceReferenceName: faceLabel,
          createdAtMs: Date.now(),
          hasLocalBlob: true,
        };

        setRecordings((prev) => [item, ...prev]);

        if (user && user.emailVerified) {
          void createUserRecordingMeta(user, {
            id: recId,
            ownerId: user.uid,
            title,
            durationMs: finalDuration,
            resolution: settings.resolution,
            mimeType,
            sizeBytes: blob.size,
            faceReferenceName: faceLabel,
          });
        }

        setUsageStats((prev) => {
          const next: UsageStats = {
            ...prev,
            totalRecordingSeconds:
              prev.totalRecordingSeconds + Math.round(finalDuration / 1000),
            lastActiveAtMs: Date.now(),
          };
          if (user && user.emailVerified) {
            void saveUserUsageStats(user, next);
          }
          return next;
        });

        setRecordingActive(false);
        setRecordingPaused(false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setRecordingActive(true);
      setRecordingPaused(false);
    } catch (err) {
      setCameraError(
        err instanceof Error ? `Recording error: ${err.message}` : 'Could not start recording.'
      );
    }
  }, [
    cameraActive,
    settings.frameRate,
    settings.preferredMicId,
    settings.resolution,
    settings.studioMode,
    selectedFormatMime,
    selectedFace,
    user,
    recordingPaused,
  ]);

  const handlePauseRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.pause();
      recordingAccumulatedMsRef.current += Date.now() - recordingStartTsRef.current;
      setRecordingPaused(true);
    }
  };

  const handleResumeRecording = () => {
    if (mediaRecorderRef.current?.state === 'paused') {
      recordingStartTsRef.current = Date.now();
      mediaRecorderRef.current.resume();
      setRecordingPaused(false);
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleDeleteRecording = async (id: string) => {
    await deleteRecordingBlob(id);
    setRecordings((prev) => prev.filter((r) => r.id !== id));
    if (user && user.emailVerified) {
      await deleteUserRecordingMeta(user, id);
    }
  };

  // Subject Reference CRUD
  const handleSaveNewFace = async (payload: {
    name: string;
    imageDataUrl: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    width: number;
    height: number;
    qualityScore: number;
    framingType: FramingType;
    angle: SubjectAngle;
    subjectGroupId?: string;
    consentConfirmed: boolean;
  }) => {
    const id = `face_${Date.now()}`;
    const newFace: FaceReferenceItem = {
      id,
      ownerId: user?.uid || 'guest',
      ...payload,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    setUserFaces((prev) => [newFace, ...prev]);
    setSelectedFaceId(id);

    if (user && user.emailVerified) {
      await createUserFace(user, newFace);
    }

    setUsageStats((prev) => {
      const next: UsageStats = {
        ...prev,
        totalFacesUploaded: prev.totalFacesUploaded + 1,
        lastActiveAtMs: Date.now(),
      };
      if (user && user.emailVerified) {
        void saveUserUsageStats(user, next);
      }
      return next;
    });
  };

  const handleRenameFace = async (faceId: string, newName: string) => {
    setUserFaces((prev) =>
      prev.map((f) => (f.id === faceId ? { ...f, name: newName } : f))
    );
    if (user && user.emailVerified) {
      await renameUserFace(user, faceId, newName);
    }
  };

  const handleDeleteFace = async (faceId: string) => {
    setUserFaces((prev) => prev.filter((f) => f.id !== faceId));
    if (selectedFaceId === faceId) {
      setSelectedFaceId(BUILT_IN_SAMPLE_FACES[0].id);
    }
    if (user && user.emailVerified) {
      await deleteUserFace(user, faceId);
    }
  };

  const handleClearSessionData = async () => {
    handleStopCamera();
    await clearAllLocalSessionData();
    setRecordings([]);
    if (!user) {
      setUserFaces([]);
    }
  };

  return (
    <div className="min-h-screen flex bg-zinc-50 dark:bg-[#090A0F] text-zinc-900 dark:text-zinc-100 overflow-x-hidden">
      <StudioSidebar
        activeView={activeView}
        onSelectView={setActiveView}
        cameraActive={cameraActive}
        swapActive={swapActive && !swapPaused}
        recordingActive={recordingActive}
        userEmail={user?.email}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <StudioTopBar
          activeView={activeView}
          swapActive={swapActive}
          cameraActive={cameraActive}
          hasSelectedFace={Boolean(selectedFace)}
          onQuickStartSwap={() => void handleStartSwap()}
          onStopSwap={() => {
            setSwapActive(false);
            setSwapPaused(false);
          }}
          onOpenUpload={() => setUploadModalOpen(true)}
        />

        <main className="flex-1 overflow-y-auto pb-20 pb-safe lg:pb-0">
          {activeView === 'overview' && (
            <OverviewView
              faces={allFaces}
              selectedFaceId={selectedFace?.id || ''}
              recordings={recordings}
              cameraActive={cameraActive}
              swapActive={swapActive && !swapPaused}
              aiModelReady={aiModelReady}
              telemetry={telemetry}
              settings={settings}
              usageStats={usageStats}
              backendCapabilities={backendCapabilities}
              deviceProfile={deviceProfile}
              onSelectFace={setSelectedFaceId}
              onNavigate={setActiveView}
              onQuickStartSwap={(mode) => void handleStartSwap(mode)}
              onOpenUpload={() => setUploadModalOpen(true)}
            />
          )}

          {activeView === 'live-studio' && (
            <LiveStudioView
              faces={allFaces}
              selectedFace={selectedFace}
              cameraDevices={cameraDevices}
              cameraActive={cameraActive}
              cameraError={cameraError}
              swapActive={swapActive}
              swapPaused={swapPaused}
              aiModelReady={aiModelReady}
              aiModelError={aiModelError}
              settings={settings}
              compareMode={compareMode}
              telemetry={telemetry}
              backendCapabilities={backendCapabilities}
              deviceProfile={deviceProfile}
              recordingActive={recordingActive}
              recordingPaused={recordingPaused}
              recordingElapsedMs={recordingElapsedMs}
              masterCanvas={masterCanvasRef.current}
              overlayCanvas={engineRef.current?.getLatestOverlayCanvas() || null}
              onSelectFace={setSelectedFaceId}
              onDeleteFace={handleDeleteFace}
              onOpenUpload={() => setUploadModalOpen(true)}
              onStartCamera={() => void handleStartCamera()}
              onStopCamera={handleStopCamera}
              onFlipCamera={handleFlipCamera}
              onStartSwap={() => void handleStartSwap()}
              onPauseSwap={() => setSwapPaused(true)}
              onResumeSwap={() => setSwapPaused(false)}
              onStopSwap={() => {
                setSwapActive(false);
                setSwapPaused(false);
              }}
              onSetCompareMode={setCompareMode}
              onUpdateSettings={handleUpdateSettings}
              onResetBackgroundPlate={handleResetBackgroundPlate}
              onStartRecording={() => void handleStartRecording()}
              onStopRecording={handleStopRecording}
            />
          )}

          {activeView === 'face-library' && (
            <FaceLibraryView
              faces={allFaces}
              selectedFaceId={selectedFace?.id || ''}
              onSelectAndLaunch={(id) => {
                setSelectedFaceId(id);
                setActiveView('live-studio');
              }}
              onRenameFace={handleRenameFace}
              onDeleteFace={handleDeleteFace}
              onOpenUpload={() => setUploadModalOpen(true)}
            />
          )}

          {activeView === 'recording' && (
            <RecordingStudioView
              cameraActive={cameraActive}
              swapActive={swapActive && !swapPaused}
              recordingActive={recordingActive}
              recordingPaused={recordingPaused}
              recordingElapsedMs={recordingElapsedMs}
              recordings={recordings}
              micDevices={micDevices}
              settings={settings}
              supportedMimeTypes={supportedMimeTypes}
              selectedFormatMime={selectedFormatMime}
              masterCanvas={masterCanvasRef.current}
              onSelectFormatMime={setSelectedFormatMime}
              onUpdateSettings={handleUpdateSettings}
              onStartCamera={() => void handleStartCamera()}
              onStartRecording={() => void handleStartRecording()}
              onPauseRecording={handlePauseRecording}
              onResumeRecording={handleResumeRecording}
              onStopRecording={handleStopRecording}
              onDeleteRecording={handleDeleteRecording}
            />
          )}

          {activeView === 'virtual-camera' && (
            <VirtualCameraView
              cameraActive={cameraActive}
              swapActive={swapActive && !swapPaused}
              processedStream={processedStream}
              masterCanvas={masterCanvasRef.current}
              settings={settings}
              deviceProfile={deviceProfile}
              onStartCamera={() => void handleStartCamera()}
              onStartSwap={() => void handleStartSwap()}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settings={settings}
              cameraDevices={cameraDevices}
              micDevices={micDevices}
              backendCapabilities={backendCapabilities}
              deviceProfile={deviceProfile}
              onUpdateSettings={handleUpdateSettings}
              onRefreshCapabilities={fetchBackendCapabilities}
              onResetBackgroundPlate={handleResetBackgroundPlate}
              onClearSessionData={handleClearSessionData}
            />
          )}

          {activeView === 'account' && (
            <AccountView
              user={user}
              authLoading={authLoading}
              onRefreshUser={() => setAuthRefreshTick((t) => t + 1)}
            />
          )}
        </main>
      </div>

      {engineRef.current && (
        <FaceUploadModal
          isOpen={uploadModalOpen}
          engine={engineRef.current}
          existingFaces={allFaces}
          onClose={() => setUploadModalOpen(false)}
          onSaveFace={handleSaveNewFace}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}
