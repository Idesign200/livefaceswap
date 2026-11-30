export type StudioView =
  | 'overview'
  | 'live-studio'
  | 'face-library'
  | 'recording'
  | 'virtual-camera'
  | 'settings'
  | 'account';

export type StudioMode = 'face-swap' | 'full-human';
export type FramingType = 'face' | 'half-body' | 'full-body';
export type SubjectAngle = 'front' | 'left' | 'right' | 'back';
export type CameraFacing = 'user' | 'environment';

export type ResolutionPreset = '480p' | '720p' | '1080p';
export type ProcessingQuality = 'performance' | 'balanced' | 'high';
export type EngineMode = 'webgl-landmarks' | 'remote-onnx';
export type PreviewCompareMode = 'swapped' | 'original' | 'split';

export interface FaceReferenceItem {
  id: string;
  ownerId: string;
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
  isBuiltInSample?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface VideoRecordingItem {
  id: string;
  ownerId: string;
  title: string;
  durationMs: number;
  resolution: ResolutionPreset;
  mimeType: string;
  sizeBytes: number;
  faceReferenceName: string;
  createdAtMs: number;
  hasLocalBlob?: boolean;
}

export interface StudioSettings {
  preferredCameraId: string;
  preferredMicId: string;
  cameraFacing: CameraFacing;
  resolution: ResolutionPreset;
  frameRate: number;
  processingQuality: ProcessingQuality;
  studioMode: StudioMode;
  darkMode: boolean;
  blendingStrength: number;
  faceAlignment: number;
  lightingAdaptation: number;
  inferenceEndpoint: string;
  engineMode: EngineMode;
  showPoseOverlay: boolean;
}

export interface UsageStats {
  totalSwapsStarted: number;
  totalRecordingSeconds: number;
  totalFacesUploaded: number;
  lastActiveAtMs: number;
}

export interface TelemetrySnapshot {
  fps: number;
  latencyMs: number;
  p95LatencyMs: number;
  faceDetected: boolean;
  trackingConfidence: number;
  headYawDeg: number;
  headPitchDeg: number;
  headRollDeg: number;
  blinkLeft: number;
  blinkRight: number;
  jawOpen: number;
  smileScore: number;
  poseDetected: boolean;
  poseKeypointCount: number;
  handsDetectedCount: number;
  segmentationActive: boolean;
  backgroundPreservedPct: number;
  activeReferenceAngle: SubjectAngle;
  visibleBodyZones: string[];
  outputWidth: number;
  outputHeight: number;
  backendLabel: string;
  recommendedScale: number;
  droppedFrames: number;
}

export interface FaceValidationResult {
  valid: boolean;
  faceCount: number;
  qualityScore: number;
  framingType: FramingType;
  detectedParts: {
    hasFace: boolean;
    hasTorso: boolean;
    hasArms: boolean;
    hasLegs: boolean;
    hasFeet: boolean;
    hasClothes: boolean;
  };
  warnings: string[];
  error?: string;
  symmetryScore: number;
  brightnessScore: number;
  coverageScore: number;
}

export interface BackendCapabilities {
  onDeviceEngine: {
    faceLandmarker: boolean;
    poseLandmarker: boolean;
    handLandmarker: boolean;
    humanParsingMulticlass: boolean;
    webgl2SkeletalMesh: boolean;
    cleanPlateBackground: boolean;
    visiblePersonReplacement: boolean;
  };
  neuralBackend: {
    configured: boolean;
    reachable: boolean;
    supportsFramingMatchedSynthesis: boolean;
    supportsIdentityVideoSynthesis: boolean;
    protocol: string;
    note: string;
  };
}
