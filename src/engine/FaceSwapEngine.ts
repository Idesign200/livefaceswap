import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  ImageSegmenter,
  NormalizedLandmark,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import {
  buildFaceMeshIndices,
  buildVertexFeatherWeights,
  FACE_OVAL_INDICES,
  NOSE_BRIDGE_INDEX,
  Point2D,
  SKIN_SAMPLE_INDICES,
} from './faceMeshTopology';
import {
  buildCloseUpHeadMesh,
  buildVisibleHumanMesh,
  hasVisibleLandmark,
} from './humanMeshBuilder';
import {
  EngineMode,
  FaceReferenceItem,
  FaceValidationResult,
  FramingType,
  PreviewCompareMode,
  ProcessingQuality,
  StudioMode,
  SubjectAngle,
  TelemetrySnapshot,
} from '../types/studio';

interface ColorStats {
  yMean: number;
  yStd: number;
  cbMean: number;
  crMean: number;
}

export interface PreparedSubjectView {
  id: string;
  name: string;
  angle: SubjectAngle;
  framingType: FramingType;
  faceImage: HTMLImageElement;
  uvCoords: Float32Array;
  meshIndices: Uint16Array;
  featherWeights: Float32Array;
  colorStats: ColorStats;
  faceTexture: WebGLTexture | null;
  segmentedBodyCanvas: HTMLCanvasElement;
  bodyTexture: WebGLTexture | null;
  poseLandmarks: NormalizedLandmark[];
  hasBodyPose: boolean;
}

export interface LiveRenderOptions {
  studioMode: StudioMode;
  blendingStrength: number;
  faceAlignment: number;
  lightingAdaptation: number;
  compareMode: PreviewCompareMode;
  qualityMode: ProcessingQuality;
  engineMode: EngineMode;
  inferenceEndpoint?: string;
  showPoseOverlay: boolean;
}

const VIDEO_VERT_SHADER = `#version 300 es
in vec2 aPos;
in vec2 aUV;
out vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const VIDEO_FRAG_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D uVideoTex;
in vec2 vUV;
out vec4 fragColor;
void main() {
  fragColor = texture(uVideoTex, vUV);
}`;

// Base pass for Mode B matching original webcam framing 1:1:
// Keeps all background pixels outside the live subject silhouette 100% original,
// and fills inside the live person mask with the captured clean background plate
// so silhouette differences (hair, shoulders, clothing) never ghost behind the replacement.
const BG_CLEAN_FRAG_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D uVideoTex;
uniform sampler2D uCleanBgTex;
uniform sampler2D uLiveMaskTex;
uniform int uCompareMode;
uniform float uSplitRatio;
in vec2 vUV;
out vec4 fragColor;

void main() {
  vec4 live = texture(uVideoTex, vUV);
  if (uCompareMode == 1 || (uCompareMode == 2 && vUV.x < uSplitRatio)) {
    fragColor = live;
    return;
  }

  float personMask = texture(uLiveMaskTex, vUV).r;
  vec4 cleanBg = texture(uCleanBgTex, vUV);
  float cleanMix = smoothstep(0.32, 0.72, personMask);
  fragColor = vec4(mix(live.rgb, cleanBg.rgb, cleanMix), 1.0);
}`;

const MESH_VERT_SHADER = `#version 300 es
in vec2 aLivePos;
in vec2 aRefUV;
in float aFeather;
out vec2 vRefUV;
out vec2 vLiveUV;
out float vFeather;
void main() {
  vRefUV = aRefUV;
  vLiveUV = vec2(aLivePos.x * 0.5 + 0.5, 1.0 - (aLivePos.y * 0.5 + 0.5));
  vFeather = aFeather;
  gl_Position = vec4(aLivePos, 0.0, 1.0);
}`;

const MESH_FRAG_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D uRefTex;
uniform sampler2D uVideoTex;
uniform float uBlendStrength;
uniform float uLightingStrength;
uniform vec4 uRefStats;
uniform vec4 uLiveStats;
uniform int uCompareMode;
uniform float uSplitRatio;
uniform int uRespectTexAlpha;

in vec2 vRefUV;
in vec2 vLiveUV;
in float vFeather;
out vec4 fragColor;

vec3 rgbToYCbCr(vec3 c) {
  float y  =  0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  float cb = -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b + 0.5;
  float cr =  0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b + 0.5;
  return vec3(y, cb, cr);
}

vec3 yCbCrToRgb(vec3 ycc) {
  float cb = ycc.y - 0.5;
  float cr = ycc.z - 0.5;
  float r = ycc.x + 1.402 * cr;
  float g = ycc.x - 0.344136 * cb - 0.714136 * cr;
  float b = ycc.x + 1.772 * cb;
  return clamp(vec3(r, g, b), 0.0, 1.0);
}

void main() {
  if (uCompareMode == 1) discard;
  if (uCompareMode == 2 && vLiveUV.x < uSplitRatio) discard;

  vec4 refColor = texture(uRefTex, vRefUV);
  float texAlpha = uRespectTexAlpha == 1 ? refColor.a : 1.0;
  if (texAlpha < 0.04) discard;

  vec2 camUV = clamp(vLiveUV, vec2(0.005), vec2(0.995));
  vec4 liveColor = texture(uVideoTex, camUV);

  vec3 refYcc = rgbToYCbCr(refColor.rgb);
  float stdRatio = clamp(uLiveStats.y / max(uRefStats.y, 0.025), 0.65, 1.55);
  float matchedY = (refYcc.x - uRefStats.x) * mix(1.0, stdRatio, 0.62) + uLiveStats.x;
  float matchedCb = refYcc.y + (uLiveStats.z - uRefStats.z) * 0.45;
  float matchedCr = refYcc.z + (uLiveStats.w - uRefStats.w) * 0.45;

  vec3 adaptedRgb = yCbCrToRgb(vec3(
    mix(refYcc.x, clamp(matchedY, 0.03, 0.97), uLightingStrength),
    mix(refYcc.y, clamp(matchedCb, 0.15, 0.85), uLightingStrength * 0.75),
    mix(refYcc.z, clamp(matchedCr, 0.15, 0.85), uLightingStrength * 0.75)
  ));

  float alpha = clamp(vFeather * texAlpha * uBlendStrength, 0.0, 1.0);
  if (uRespectTexAlpha == 1) {
    fragColor = vec4(adaptedRgb, alpha);
  } else {
    vec3 liveYcc = rgbToYCbCr(liveColor.rgb);
    vec3 finalYcc = rgbToYCbCr(adaptedRgb);
    finalYcc.x = mix(finalYcc.x, liveYcc.x, 0.18 * uLightingStrength);
    fragColor = vec4(mix(liveColor.rgb, yCbCrToRgb(finalYcc), alpha), alpha);
  }
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create WebGL2 shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader error: ${info}`);
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  if (!program) throw new Error('Failed to create WebGL2 program');
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`WebGL2 link error: ${gl.getProgramInfoLog(program)}`);
  }
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  return program;
}

function sampleColorStatsFromSource(
  source: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
  landmarks: NormalizedLandmark[],
  sampleCanvas: HTMLCanvasElement
): ColorStats {
  const w = 160;
  const h = Math.max(90, Math.round((height / Math.max(1, width)) * w));
  sampleCanvas.width = w;
  sampleCanvas.height = h;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { yMean: 0.5, yStd: 0.12, cbMean: 0.5, crMean: 0.5 };

  ctx.drawImage(source, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h).data;

  const yVals: number[] = [];
  let cbSum = 0;
  let crSum = 0;

  for (const idx of SKIN_SAMPLE_INDICES) {
    const lm = landmarks[idx];
    if (!lm) continue;
    const px = Math.min(w - 1, Math.max(0, Math.round(lm.x * w)));
    const py = Math.min(h - 1, Math.max(0, Math.round(lm.y * h)));
    const offset = (py * w + px) * 4;
    const r = imgData[offset] / 255;
    const g = imgData[offset + 1] / 255;
    const b = imgData[offset + 2] / 255;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = -0.168736 * r - 0.331264 * g + 0.5 * b + 0.5;
    const cr = 0.5 * r - 0.418688 * g - 0.081312 * b + 0.5;
    yVals.push(y);
    cbSum += cb;
    crSum += cr;
  }

  if (yVals.length === 0) return { yMean: 0.5, yStd: 0.12, cbMean: 0.5, crMean: 0.5 };
  const yMean = yVals.reduce((a, b) => a + b, 0) / yVals.length;
  const variance =
    yVals.reduce((acc, v) => acc + (v - yMean) * (v - yMean), 0) / yVals.length;
  return {
    yMean,
    yStd: Math.max(0.03, Math.sqrt(variance)),
    cbMean: cbSum / yVals.length,
    crMean: crSum / yVals.length,
  };
}

export class FaceSwapEngine {
  private static logFilterInstalled = false;

  private imageFaceLandmarker: FaceLandmarker | null = null;
  private videoFaceLandmarker: FaceLandmarker | null = null;
  private imagePoseLandmarker: PoseLandmarker | null = null;
  private videoPoseLandmarker: PoseLandmarker | null = null;
  private videoHandLandmarker: HandLandmarker | null = null;
  private imageSegmenter: ImageSegmenter | null = null;
  private videoSegmenter: ImageSegmenter | null = null;

  private initPromise: Promise<void> | null = null;
  private backendLabel = 'Initializing AI Models...';

  // WebGL2 state
  private gl: WebGL2RenderingContext | null = null;
  private glCanvas: HTMLCanvasElement | null = null;
  private videoProgram: WebGLProgram | null = null;
  private bgCleanProgram: WebGLProgram | null = null;
  private meshProgram: WebGLProgram | null = null;
  private videoVAO: WebGLVertexArrayObject | null = null;
  private meshVAO: WebGLVertexArrayObject | null = null;

  private videoTex: WebGLTexture | null = null;
  private cleanBgTex: WebGLTexture | null = null;
  private liveMaskTex: WebGLTexture | null = null;

  private meshPosBuffer: WebGLBuffer | null = null;
  private meshUVBuffer: WebGLBuffer | null = null;
  private meshFeatherBuffer: WebGLBuffer | null = null;
  private meshIndexBuffer: WebGLBuffer | null = null;

  private sampleCanvas: HTMLCanvasElement;
  private liveMaskCanvas: HTMLCanvasElement;
  private cleanBgCanvas: HTMLCanvasElement;
  private cleanBgInitialized = false;
  private prevMaskFloats: Float32Array | null = null;

  private subjectViews: Map<SubjectAngle, PreparedSubjectView> = new Map();
  private activeAngle: SubjectAngle = 'front';

  private smoothedFaceLandmarks: Point2D[] | null = null;
  private smoothedPoseLandmarks: Point2D[] | null = null;
  private lastVideoTimestampMs = -1;
  private frameCounter = 0;

  // Remote GPU Neural Synthesis state
  private lastRemoteFrameAt = 0;
  private remoteInFlight = false;
  private remoteBitmap: ImageBitmap | null = null;
  private overlayCanvas: HTMLCanvasElement;

  constructor() {
    this.sampleCanvas = document.createElement('canvas');
    this.liveMaskCanvas = document.createElement('canvas');
    this.cleanBgCanvas = document.createElement('canvas');
    this.overlayCanvas = document.createElement('canvas');
  }

  public getBackendLabel(): string {
    return this.backendLabel;
  }

  public resetCleanBackgroundPlate(): void {
    this.cleanBgInitialized = false;
    this.prevMaskFloats = null;
  }

  private static installMediaPipeInfoLogFilter(): void {
    if (FaceSwapEngine.logFilterInstalled || typeof console === 'undefined') return;
    FaceSwapEngine.logFilterInstalled = true;
    const origError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
      const first = args[0];
      if (
        typeof first === 'string' &&
        (first.startsWith('INFO:') ||
          first.includes('Created TensorFlow Lite XNNPACK delegate'))
      ) {
        console.info(...args);
        return;
      }
      origError(...args);
    };
  }

  public async initialize(): Promise<void> {
    if (
      this.imageFaceLandmarker &&
      this.videoFaceLandmarker &&
      this.videoPoseLandmarker &&
      this.videoHandLandmarker &&
      this.videoSegmenter
    ) {
      return;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      FaceSwapEngine.installMediaPipeInfoLogFilter();
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');

      let canUseWebGL2 = false;
      try {
        const probeCanvas = document.createElement('canvas');
        canUseWebGL2 = Boolean(probeCanvas.getContext('webgl2'));
      } catch {
        canUseWebGL2 = false;
      }

      const preferredDelegate: 'GPU' | 'CPU' = canUseWebGL2 ? 'GPU' : 'CPU';

      const loadWithFallback = async <T>(
        factory: (delegate: 'GPU' | 'CPU') => Promise<T>
      ): Promise<{ instance: T; usedGpu: boolean }> => {
        if (preferredDelegate === 'GPU') {
          try {
            return { instance: await factory('GPU'), usedGpu: true };
          } catch {
            // Fall back silently to CPU XNNPACK
          }
        }
        return { instance: await factory('CPU'), usedGpu: false };
      };

      const [
        imgFace,
        vidFace,
        imgPose,
        vidPose,
        vidHand,
        imgSeg,
        vidSeg,
      ] = await Promise.all([
        loadWithFallback((delegate) =>
          FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate },
            runningMode: 'IMAGE',
            numFaces: 2,
            minFaceDetectionConfidence: 0.45,
          })
        ),
        loadWithFallback((delegate) =>
          FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate },
            runningMode: 'VIDEO',
            numFaces: 1,
            minFaceDetectionConfidence: 0.45,
            minFacePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          })
        ),
        loadWithFallback((delegate) =>
          PoseLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: '/models/pose_landmarker_full.task', delegate },
            runningMode: 'IMAGE',
            numPoses: 1,
            minPoseDetectionConfidence: 0.35,
          })
        ),
        loadWithFallback((delegate) =>
          PoseLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: '/models/pose_landmarker_full.task', delegate },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.45,
            minPosePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          })
        ),
        loadWithFallback((delegate) =>
          HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.45,
            minHandPresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          })
        ),
        loadWithFallback((delegate) =>
          ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/models/selfie_multiclass_256x256.tflite',
              delegate,
            },
            runningMode: 'IMAGE',
            outputConfidenceMasks: true,
            outputCategoryMask: false,
          })
        ),
        loadWithFallback((delegate) =>
          ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/models/selfie_multiclass_256x256.tflite',
              delegate,
            },
            runningMode: 'VIDEO',
            outputConfidenceMasks: true,
            outputCategoryMask: false,
          })
        ),
      ]);

      this.imageFaceLandmarker = imgFace.instance;
      this.videoFaceLandmarker = vidFace.instance;
      this.imagePoseLandmarker = imgPose.instance;
      this.videoPoseLandmarker = vidPose.instance;
      this.videoHandLandmarker = vidHand.instance;
      this.imageSegmenter = imgSeg.instance;
      this.videoSegmenter = vidSeg.instance;

      this.backendLabel = vidPose.usedGpu
        ? 'Holistic MediaPipe GPU (Face + Pose + Hands + Segmentation) + WebGL2'
        : 'MediaPipe XNNPACK (Face + Pose + Hands + Segmentation) + WebGL2';
    })();

    return this.initPromise;
  }

  public async analyzeReferenceImage(
    img: HTMLImageElement
  ): Promise<FaceValidationResult> {
    await this.initialize();
    if (!this.imageFaceLandmarker || !this.imagePoseLandmarker || !this.imageSegmenter) {
      return {
        valid: false,
        faceCount: 0,
        qualityScore: 0,
        framingType: 'face',
        detectedParts: {
          hasFace: false,
          hasTorso: false,
          hasArms: false,
          hasLegs: false,
          hasFeet: false,
          hasClothes: false,
        },
        warnings: [],
        error: 'AI models are still initializing.',
        symmetryScore: 0,
        brightnessScore: 0,
        coverageScore: 0,
      };
    }

    const faceRes = this.imageFaceLandmarker.detect(img);
    const faceCount = faceRes.faceLandmarks.length;

    if (faceCount === 0) {
      return {
        valid: false,
        faceCount: 0,
        qualityScore: 0,
        framingType: 'face',
        detectedParts: {
          hasFace: false,
          hasTorso: false,
          hasArms: false,
          hasLegs: false,
          hasFeet: false,
          hasClothes: false,
        },
        warnings: [],
        error: 'No face detected. Upload a clear portrait, half-body, or full-body photo.',
        symmetryScore: 0,
        brightnessScore: 0,
        coverageScore: 0,
      };
    }

    if (faceCount > 1) {
      return {
        valid: false,
        faceCount,
        qualityScore: 30,
        framingType: 'face',
        detectedParts: {
          hasFace: true,
          hasTorso: false,
          hasArms: false,
          hasLegs: false,
          hasFeet: false,
          hasClothes: false,
        },
        warnings: ['Multiple people detected.'],
        error: 'Multiple faces detected. Crop to a single person.',
        symmetryScore: 50,
        brightnessScore: 50,
        coverageScore: 50,
      };
    }

    const poseRes = this.imagePoseLandmarker.detect(img);
    const poseLms = poseRes.landmarks[0] || [];
    const vis = (i: number, minV = 0.35) => (poseLms[i]?.visibility ?? 0) > minV;
    const hasTorso = vis(11) && vis(12) && (vis(23) || vis(24));
    const hasArms = (vis(13) && vis(15)) || (vis(14) && vis(16));
    const hasLegs = (vis(25) && vis(27)) || (vis(26) && vis(28));
    const hasFeet = vis(27, 0.25) || vis(28, 0.25) || vis(29, 0.2) || vis(30, 0.2) || vis(31, 0.2) || vis(32, 0.2);

    let clothesPixels = 0;
    const segRes = this.imageSegmenter.segment(img);
    if (segRes.confidenceMasks && segRes.confidenceMasks.length >= 5) {
      const clothesMask = segRes.confidenceMasks[4].getAsFloat32Array();
      for (let i = 0; i < clothesMask.length; i += 4) {
        if (clothesMask[i] > 0.45) clothesPixels++;
      }
      segRes.close();
    }
    const hasClothes = clothesPixels > 45;

    let framingType: FramingType = 'face';
    if (hasTorso && hasLegs) {
      framingType = 'full-body';
    } else if (vis(11) && vis(12) && (hasTorso || hasArms || hasClothes)) {
      framingType = 'half-body';
    }

    const lms = faceRes.faceLandmarks[0];
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const idx of FACE_OVAL_INDICES) {
      const p = lms[idx];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const faceArea = (maxX - minX) * (maxY - minY);
    const targetArea = framingType === 'full-body' ? 0.015 : framingType === 'half-body' ? 0.04 : 0.14;
    const coverageScore = Math.min(100, Math.round((faceArea / targetArea) * 100));

    const nose = lms[1];
    const leftCheek = lms[234];
    const rightCheek = lms[454];
    const dLeft = Math.hypot(nose.x - leftCheek.x, nose.y - leftCheek.y);
    const dRight = Math.hypot(rightCheek.x - nose.x, rightCheek.y - nose.y);
    const symmetryScore = Math.round((Math.min(dLeft, dRight) / Math.max(dLeft, dRight, 1e-5)) * 100);

    const stats = sampleColorStatsFromSource(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      lms,
      this.sampleCanvas
    );
    const brightnessScore = Math.max(
      30,
      Math.round((1 - Math.min(1, Math.abs(stats.yMean - 0.52) * 2.0)) * 100)
    );

    const warnings: string[] = [];
    if (framingType === 'face') {
      warnings.push(
        'Face-only photo: ready for Mode A (Face Swap) and close-up head/hair replacement. Shoulders, torso, arms, and clothing cannot be replaced from a face portrait alone.'
      );
    } else if (framingType === 'half-body') {
      warnings.push(
        'Half-body framing detected: supports face, hair, neck, shoulders, torso, arms, and top clothing replacement. Upload a full-body photo if your webcam also shows legs.'
      );
    } else if (framingType === 'full-body' && !hasFeet) {
      warnings.push(
        'Full-body upper/lower garments detected; feet are near the frame edge.'
      );
    }
    if (stats.yMean < 0.24) {
      warnings.push('Subject lighting is dark; brighter even lighting improves replacement fidelity.');
    }

    const qualityScore = Math.round(
      Math.min(100, coverageScore * 0.3 + symmetryScore * 0.35 + brightnessScore * 0.35)
    );

    return {
      valid: true,
      faceCount: 1,
      qualityScore,
      framingType,
      detectedParts: {
        hasFace: true,
        hasTorso,
        hasArms,
        hasLegs,
        hasFeet,
        hasClothes,
      },
      warnings,
      symmetryScore,
      brightnessScore,
      coverageScore,
    };
  }

  private createSegmentedSubjectCanvas(img: HTMLImageElement): HTMLCanvasElement {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !this.imageSegmenter) return canvas;

    ctx.drawImage(img, 0, 0, w, h);
    const segRes = this.imageSegmenter.segment(img);

    if (segRes.confidenceMasks && segRes.confidenceMasks.length > 0) {
      const bgMaskObj = segRes.confidenceMasks[0];
      const mw = bgMaskObj.width;
      const mh = bgMaskObj.height;
      const bgMask = bgMaskObj.getAsFloat32Array();

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = mw;
      maskCanvas.height = mh;
      const mCtx = maskCanvas.getContext('2d');
      if (mCtx) {
        const mImg = mCtx.createImageData(mw, mh);
        for (let i = 0; i < bgMask.length; i++) {
          const fg = Math.min(1, Math.max(0, 1 - bgMask[i]));
          const alpha = fg < 0.22 ? 0 : fg > 0.68 ? 255 : Math.round(((fg - 0.22) / 0.46) * 255);
          mImg.data[i * 4] = 255;
          mImg.data[i * 4 + 1] = 255;
          mImg.data[i * 4 + 2] = 255;
          mImg.data[i * 4 + 3] = alpha;
        }
        mCtx.putImageData(mImg, 0, 0);

        ctx.globalCompositeOperation = 'destination-in';
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(maskCanvas, 0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
      segRes.close();
    }

    return canvas;
  }

  public async prepareSubjectGroup(
    primary: FaceReferenceItem,
    groupItems: FaceReferenceItem[]
  ): Promise<void> {
    await this.initialize();
    this.subjectViews.clear();

    const targets = groupItems.length > 0 ? groupItems : [primary];
    for (const item of targets) {
      const view = await this.buildPreparedSubjectView(item);
      if (view) {
        this.subjectViews.set(item.angle || 'front', view);
      }
    }
    if (!this.subjectViews.has('front') && this.subjectViews.size > 0) {
      const first = this.subjectViews.values().next().value;
      if (first) this.subjectViews.set('front', first);
    }
    this.activeAngle = primary.angle || 'front';
  }

  private async buildPreparedSubjectView(
    item: FaceReferenceItem
  ): Promise<PreparedSubjectView | null> {
    if (!this.imageFaceLandmarker || !this.imagePoseLandmarker) return null;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Failed to load reference image: ${item.name}`));
      el.src = item.imageDataUrl;
    });

    const faceDet = this.imageFaceLandmarker.detect(img);
    if (faceDet.faceLandmarks.length === 0) {
      throw new Error(`No face detected in "${item.name}".`);
    }

    const lms = faceDet.faceLandmarks[0];
    const pts2D: Point2D[] = lms.slice(0, 468).map((p) => ({ x: p.x, y: p.y }));
    const uvCoords = new Float32Array(468 * 2);
    for (let i = 0; i < 468; i++) {
      uvCoords[i * 2] = pts2D[i].x;
      uvCoords[i * 2 + 1] = pts2D[i].y;
    }

    const meshIndices = buildFaceMeshIndices(pts2D);
    const featherWeights = buildVertexFeatherWeights();
    const colorStats = sampleColorStatsFromSource(
      img,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      lms,
      this.sampleCanvas
    );

    const poseDet = this.imagePoseLandmarker.detect(img);
    const poseLandmarks = poseDet.landmarks[0] || [];
    const hasBodyPose =
      poseLandmarks.length >= 25 &&
      (poseLandmarks[11]?.visibility ?? 0) > 0.3 &&
      (poseLandmarks[12]?.visibility ?? 0) > 0.3;

    const segmentedBodyCanvas = this.createSegmentedSubjectCanvas(img);

    let faceTexture: WebGLTexture | null = null;
    let bodyTexture: WebGLTexture | null = null;
    if (this.gl) {
      faceTexture = this.uploadTexture(this.gl, img);
      bodyTexture = this.uploadTexture(this.gl, segmentedBodyCanvas);
    }

    return {
      id: item.id,
      name: item.name,
      angle: item.angle || 'front',
      framingType: item.framingType || 'face',
      faceImage: img,
      uvCoords,
      meshIndices,
      featherWeights,
      colorStats,
      faceTexture,
      segmentedBodyCanvas,
      bodyTexture,
      poseLandmarks,
      hasBodyPose,
    };
  }

  private ensureWebGL(canvas: HTMLCanvasElement): WebGL2RenderingContext {
    if (this.gl && this.glCanvas === canvas) return this.gl;

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 is required for real-time synthesis.');

    this.gl = gl;
    this.glCanvas = canvas;

    this.videoProgram = createProgram(gl, VIDEO_VERT_SHADER, VIDEO_FRAG_SHADER);
    this.bgCleanProgram = createProgram(gl, VIDEO_VERT_SHADER, BG_CLEAN_FRAG_SHADER);
    this.meshProgram = createProgram(gl, MESH_VERT_SHADER, MESH_FRAG_SHADER);

    this.videoVAO = gl.createVertexArray();
    gl.bindVertexArray(this.videoVAO);
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 0, 1, 1, -1, 1, 1, -1, 1, 0, 0, 1, 1, 1, 0]),
      gl.STATIC_DRAW
    );

    const vPos = gl.getAttribLocation(this.videoProgram, 'aPos');
    const vUv = gl.getAttribLocation(this.videoProgram, 'aUV');
    gl.enableVertexAttribArray(vPos);
    gl.vertexAttribPointer(vPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(vUv);
    gl.vertexAttribPointer(vUv, 2, gl.FLOAT, false, 16, 8);

    const createLinearTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    };

    this.videoTex = createLinearTex();
    this.cleanBgTex = createLinearTex();
    this.liveMaskTex = createLinearTex();

    this.meshVAO = gl.createVertexArray();
    gl.bindVertexArray(this.meshVAO);

    this.meshPosBuffer = gl.createBuffer();
    this.meshUVBuffer = gl.createBuffer();
    this.meshFeatherBuffer = gl.createBuffer();
    this.meshIndexBuffer = gl.createBuffer();

    const mPos = gl.getAttribLocation(this.meshProgram, 'aLivePos');
    const mUv = gl.getAttribLocation(this.meshProgram, 'aRefUV');
    const mFeather = gl.getAttribLocation(this.meshProgram, 'aFeather');

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshPosBuffer);
    gl.enableVertexAttribArray(mPos);
    gl.vertexAttribPointer(mPos, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshUVBuffer);
    gl.enableVertexAttribArray(mUv);
    gl.vertexAttribPointer(mUv, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshFeatherBuffer);
    gl.enableVertexAttribArray(mFeather);
    gl.vertexAttribPointer(mFeather, 1, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    return gl;
  }

  private uploadTexture(
    gl: WebGL2RenderingContext,
    source: HTMLImageElement | HTMLCanvasElement
  ): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return tex;
  }

  private drawMeshLayer(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture,
    positionsNDC: Float32Array,
    uvs: Float32Array,
    feathers: Float32Array,
    indices: Uint16Array,
    blendStrength: number,
    lightingStrength: number,
    refStats: ColorStats,
    liveStats: ColorStats,
    compareMode: PreviewCompareMode,
    respectTexAlpha: boolean
  ): void {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.meshProgram);
    gl.bindVertexArray(this.meshVAO);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshPosBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positionsNDC, gl.DYNAMIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshUVBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.DYNAMIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshFeatherBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, feathers, gl.DYNAMIC_DRAW);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(this.meshProgram!, 'uRefTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.uniform1i(gl.getUniformLocation(this.meshProgram!, 'uVideoTex'), 1);

    gl.uniform1f(gl.getUniformLocation(this.meshProgram!, 'uBlendStrength'), blendStrength);
    gl.uniform1f(gl.getUniformLocation(this.meshProgram!, 'uLightingStrength'), lightingStrength);
    gl.uniform4f(
      gl.getUniformLocation(this.meshProgram!, 'uRefStats'),
      refStats.yMean,
      refStats.yStd,
      refStats.cbMean,
      refStats.crMean
    );
    gl.uniform4f(
      gl.getUniformLocation(this.meshProgram!, 'uLiveStats'),
      liveStats.yMean,
      liveStats.yStd,
      liveStats.cbMean,
      liveStats.crMean
    );
    gl.uniform1i(
      gl.getUniformLocation(this.meshProgram!, 'uCompareMode'),
      compareMode === 'original' ? 1 : compareMode === 'split' ? 2 : 0
    );
    gl.uniform1f(gl.getUniformLocation(this.meshProgram!, 'uSplitRatio'), 0.5);
    gl.uniform1i(
      gl.getUniformLocation(this.meshProgram!, 'uRespectTexAlpha'),
      respectTexAlpha ? 1 : 0
    );

    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.BLEND);
  }

  private updateLiveSegmentationAndCleanPlate(
    video: HTMLVideoElement,
    nowMs: number
  ): { segmentationActive: boolean; backgroundPreservedPct: number } {
    if (!this.videoSegmenter) {
      return { segmentationActive: false, backgroundPreservedPct: 100 };
    }

    const seg = this.videoSegmenter.segmentForVideo(video, nowMs);
    if (!seg.confidenceMasks || seg.confidenceMasks.length === 0) {
      seg.close();
      return { segmentationActive: false, backgroundPreservedPct: 100 };
    }

    const bgMaskObj = seg.confidenceMasks[0];
    const mw = bgMaskObj.width;
    const mh = bgMaskObj.height;
    const bgArr = bgMaskObj.getAsFloat32Array();

    if (!this.prevMaskFloats || this.prevMaskFloats.length !== bgArr.length) {
      this.prevMaskFloats = new Float32Array(bgArr.length);
      for (let i = 0; i < bgArr.length; i++) {
        this.prevMaskFloats[i] = 1.0 - bgArr[i];
      }
    } else {
      for (let i = 0; i < bgArr.length; i++) {
        const fg = 1.0 - bgArr[i];
        this.prevMaskFloats[i] = this.prevMaskFloats[i] * 0.45 + fg * 0.55;
      }
    }

    this.liveMaskCanvas.width = mw;
    this.liveMaskCanvas.height = mh;
    const mCtx = this.liveMaskCanvas.getContext('2d', { willReadFrequently: true });

    this.cleanBgCanvas.width = mw;
    this.cleanBgCanvas.height = mh;
    const bgCtx = this.cleanBgCanvas.getContext('2d', { willReadFrequently: true });

    let bgPixelCount = 0;
    if (mCtx && bgCtx) {
      const maskImg = mCtx.createImageData(mw, mh);
      for (let i = 0; i < this.prevMaskFloats.length; i++) {
        const fg = Math.min(1, Math.max(0, this.prevMaskFloats[i]));
        if (fg < 0.3) bgPixelCount++;
        const val = Math.round(fg * 255);
        maskImg.data[i * 4] = val;
        maskImg.data[i * 4 + 1] = val;
        maskImg.data[i * 4 + 2] = val;
        maskImg.data[i * 4 + 3] = 255;
      }
      mCtx.putImageData(maskImg, 0, 0);

      this.sampleCanvas.width = mw;
      this.sampleCanvas.height = mh;
      const sCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
      if (sCtx) {
        sCtx.drawImage(video, 0, 0, mw, mh);
        const currFrame = sCtx.getImageData(0, 0, mw, mh);

        if (!this.cleanBgInitialized) {
          const out = bgCtx.createImageData(mw, mh);
          for (let y = 0; y < mh; y++) {
            let lastR = currFrame.data[y * mw * 4];
            let lastG = currFrame.data[y * mw * 4 + 1];
            let lastB = currFrame.data[y * mw * 4 + 2];
            for (let x = 0; x < mw; x++) {
              const idx = y * mw + x;
              const p = idx * 4;
              if (this.prevMaskFloats[idx] < 0.25) {
                lastR = currFrame.data[p];
                lastG = currFrame.data[p + 1];
                lastB = currFrame.data[p + 2];
              }
              out.data[p] = lastR;
              out.data[p + 1] = lastG;
              out.data[p + 2] = lastB;
              out.data[p + 3] = 255;
            }
          }
          bgCtx.putImageData(out, 0, 0);
          this.cleanBgInitialized = true;
        } else {
          const prevBg = bgCtx.getImageData(0, 0, mw, mh);
          for (let i = 0; i < this.prevMaskFloats.length; i++) {
            if (this.prevMaskFloats[i] < 0.16) {
              const p = i * 4;
              prevBg.data[p] = Math.round(prevBg.data[p] * 0.85 + currFrame.data[p] * 0.15);
              prevBg.data[p + 1] = Math.round(prevBg.data[p + 1] * 0.85 + currFrame.data[p + 1] * 0.15);
              prevBg.data[p + 2] = Math.round(prevBg.data[p + 2] * 0.85 + currFrame.data[p + 2] * 0.15);
            }
          }
          bgCtx.putImageData(prevBg, 0, 0);
        }
      }
    }

    seg.close();
    return {
      segmentationActive: true,
      backgroundPreservedPct: Math.round((bgPixelCount / Math.max(1, bgArr.length)) * 100),
    };
  }

  public renderPassThroughFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): void {
    if (video.readyState < 2 || video.videoWidth === 0) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const gl = this.ensureWebGL(canvas);
    gl.viewport(0, 0, canvas.width, canvas.height);

    gl.disable(gl.BLEND);
    gl.useProgram(this.videoProgram);
    gl.bindVertexArray(this.videoVAO);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.uniform1i(gl.getUniformLocation(this.videoProgram!, 'uVideoTex'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  public processLiveFrame(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    options: LiveRenderOptions
  ): Omit<TelemetrySnapshot, 'fps' | 'p95LatencyMs' | 'recommendedScale' | 'droppedFrames'> {
    const start = performance.now();
    if (video.readyState < 2 || video.videoWidth === 0) {
      return {
        latencyMs: 0,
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
        activeReferenceAngle: this.activeAngle,
        backendLabel: this.backendLabel,
        visibleBodyZones: [],
        outputWidth: canvas.width || 1280,
        outputHeight: canvas.height || 720,
      };
    }

    // Strictly match original webcam dimensions & framing 1:1
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const gl = this.ensureWebGL(canvas);
    gl.viewport(0, 0, canvas.width, canvas.height);

    const nowMs = Math.max(this.lastVideoTimestampMs + 1, performance.now());
    this.lastVideoTimestampMs = nowMs;
    this.frameCounter++;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

    let faceDetected = false;
    let headYawDeg = 0;
    let headPitchDeg = 0;
    let headRollDeg = 0;
    let blinkLeft = 0;
    let blinkRight = 0;
    let jawOpen = 0;
    let smileScore = 0;

    let poseDetected = false;
    let poseKeypointCount = 0;
    let handsDetectedCount = 0;
    let segmentationActive = false;
    let backgroundPreservedPct = 100;
    let visibleBodyZones: string[] = [];

    const faceDet = this.videoFaceLandmarker?.detectForVideo(video, nowMs);
    const rawFaceLms = faceDet?.faceLandmarks?.[0];

    if (rawFaceLms) {
      faceDetected = true;
      visibleBodyZones.push('Face');
      const cats = faceDet?.faceBlendshapes?.[0]?.categories || [];
      const getShape = (n: string) => cats.find((c) => c.categoryName === n)?.score || 0;
      blinkLeft = getShape('eyeBlinkLeft');
      blinkRight = getShape('eyeBlinkRight');
      jawOpen = getShape('jawOpen');
      smileScore = (getShape('mouthSmileLeft') + getShape('mouthSmileRight')) * 0.5;

      const mat = faceDet?.facialTransformationMatrixes?.[0]?.data;
      if (mat && mat.length >= 16) {
        const sy = Math.hypot(mat[0], mat[4]);
        const pitch = Math.atan2(-mat[8], sy);
        const yaw = Math.atan2(mat[4], mat[0]);
        const roll = Math.atan2(mat[9], mat[10]);
        headYawDeg = Math.round((yaw * 180) / Math.PI);
        headPitchDeg = Math.round((pitch * 180) / Math.PI);
        headRollDeg = Math.round((roll * 180) / Math.PI);
      }

      if (headYawDeg > 18 && this.subjectViews.has('right')) {
        this.activeAngle = 'right';
      } else if (headYawDeg < -18 && this.subjectViews.has('left')) {
        this.activeAngle = 'left';
      } else {
        this.activeAngle = 'front';
      }

      const baseAlpha =
        options.qualityMode === 'high' ? 0.62 : options.qualityMode === 'balanced' ? 0.72 : 0.85;
      if (!this.smoothedFaceLandmarks) {
        this.smoothedFaceLandmarks = rawFaceLms.slice(0, 468).map((p) => ({ x: p.x, y: p.y }));
      } else {
        for (let i = 0; i < 468; i++) {
          const prev = this.smoothedFaceLandmarks[i];
          const curr = rawFaceLms[i];
          const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
          const gain = dist > 0.015 ? 0.92 : baseAlpha;
          prev.x = prev.x + (curr.x - prev.x) * gain;
          prev.y = prev.y + (curr.y - prev.y) * gain;
        }
      }
    } else {
      this.smoothedFaceLandmarks = null;
    }

    const activeSubject =
      this.subjectViews.get(this.activeAngle) ||
      this.subjectViews.get('front') ||
      null;

    let rawPoseLms: NormalizedLandmark[] = [];
    let leftHandCenter: Point2D | null = null;
    let rightHandCenter: Point2D | null = null;
    const handCenters: Point2D[] = [];

    if (options.studioMode === 'full-human') {
      const poseDet = this.videoPoseLandmarker?.detectForVideo(video, nowMs);
      rawPoseLms = poseDet?.landmarks?.[0] || [];
      if (rawPoseLms.length >= 25) {
        poseDetected = true;
        poseKeypointCount = rawPoseLms.filter((l) => (l.visibility ?? 0) > 0.35).length;

        const poseAlpha =
          options.qualityMode === 'high' ? 0.52 : options.qualityMode === 'balanced' ? 0.64 : 0.78;
        if (!this.smoothedPoseLandmarks || this.smoothedPoseLandmarks.length !== rawPoseLms.length) {
          this.smoothedPoseLandmarks = rawPoseLms.map((p) => ({ x: p.x, y: p.y }));
        } else {
          for (let i = 0; i < rawPoseLms.length; i++) {
            const prev = this.smoothedPoseLandmarks[i];
            const curr = rawPoseLms[i];
            const d = Math.hypot(curr.x - prev.x, curr.y - prev.y);
            const g = d > 0.025 ? 0.88 : poseAlpha;
            prev.x += (curr.x - prev.x) * g;
            prev.y += (curr.y - prev.y) * g;
          }
        }
      } else {
        this.smoothedPoseLandmarks = null;
      }

      const handDet = this.videoHandLandmarker?.detectForVideo(video, nowMs);
      if (handDet?.landmarks && handDet.landmarks.length > 0) {
        handsDetectedCount = handDet.landmarks.length;
        for (let idx = 0; idx < handDet.landmarks.length; idx++) {
          const hlms = handDet.landmarks[idx];
          const handedness = handDet.handedness?.[idx]?.[0]?.categoryName;
          const palm = hlms[9];
          if (!palm) continue;
          const pt: Point2D = { x: palm.x, y: palm.y };
          handCenters.push(pt);
          if (handedness === 'Left') leftHandCenter = pt;
          else rightHandCenter = pt;
        }
      }

      const segStatus = this.updateLiveSegmentationAndCleanPlate(video, nowMs);
      segmentationActive = segStatus.segmentationActive;
      backgroundPreservedPct = segStatus.backgroundPreservedPct;
    }

    const videoAspect = video.videoWidth / Math.max(1, video.videoHeight);
    const alignScale = 1 + ((options.faceAlignment - 50) / 50) * 0.1;

    // Build Mode B visible-only articulated mesh (shoulders+body when in frame, or head/hair/neck close-up)
    let builtBody: ReturnType<typeof buildVisibleHumanMesh> = null;
    if (options.studioMode === 'full-human' && activeSubject) {
      const refW = activeSubject.faceImage.naturalWidth || activeSubject.faceImage.width || 480;
      const refH = activeSubject.faceImage.naturalHeight || activeSubject.faceImage.height || 640;
      const refAspect = refW / Math.max(1, refH);

      if (
        this.smoothedPoseLandmarks &&
        activeSubject.hasBodyPose &&
        hasVisibleLandmark(rawPoseLms[11], 0.24) &&
        hasVisibleLandmark(rawPoseLms[12], 0.24)
      ) {
        builtBody = buildVisibleHumanMesh(
          activeSubject.poseLandmarks,
          this.smoothedPoseLandmarks,
          rawPoseLms,
          leftHandCenter,
          rightHandCenter,
          alignScale,
          videoAspect,
          refAspect
        );
      } else if (this.smoothedFaceLandmarks) {
        builtBody = buildCloseUpHeadMesh(
          activeSubject.uvCoords,
          this.smoothedFaceLandmarks,
          videoAspect,
          refAspect,
          alignScale
        );
      }

      if (builtBody) {
        visibleBodyZones = Array.from(
          new Set([...visibleBodyZones, ...builtBody.visibleBodyZones])
        );
      }
    }

    // PASS 1: 1:1 Original Webcam Background (clean plate inside live person mask only in Mode B)
    if (options.studioMode === 'full-human') {
      gl.disable(gl.BLEND);
      gl.useProgram(this.bgCleanProgram);
      gl.bindVertexArray(this.videoVAO);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      gl.uniform1i(gl.getUniformLocation(this.bgCleanProgram!, 'uVideoTex'), 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.cleanBgTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.cleanBgCanvas);
      gl.uniform1i(gl.getUniformLocation(this.bgCleanProgram!, 'uCleanBgTex'), 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.liveMaskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.liveMaskCanvas);
      gl.uniform1i(gl.getUniformLocation(this.bgCleanProgram!, 'uLiveMaskTex'), 2);

      gl.uniform1i(
        gl.getUniformLocation(this.bgCleanProgram!, 'uCompareMode'),
        options.compareMode === 'original' ? 1 : options.compareMode === 'split' ? 2 : 0
      );
      gl.uniform1f(gl.getUniformLocation(this.bgCleanProgram!, 'uSplitRatio'), 0.5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      gl.disable(gl.BLEND);
      gl.useProgram(this.videoProgram);
      gl.bindVertexArray(this.videoVAO);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
      gl.uniform1i(gl.getUniformLocation(this.videoProgram!, 'uVideoTex'), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // PASS 2: Remote GPU neural video synthesis OR On-device WebGL2 visible body + face mesh
    if (options.engineMode === 'remote-onnx' && options.inferenceEndpoint && activeSubject) {
      this.triggerRemoteSynthesisFrame(
        video,
        options,
        rawPoseLms,
        rawFaceLms || [],
        handCenters,
        visibleBodyZones
      );
      if (this.remoteBitmap && options.compareMode !== 'original') {
        gl.useProgram(this.videoProgram);
        gl.bindVertexArray(this.videoVAO);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.remoteBitmap);
        gl.uniform1i(gl.getUniformLocation(this.videoProgram!, 'uVideoTex'), 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    } else if (activeSubject) {
      const liveStats = rawFaceLms
        ? sampleColorStatsFromSource(
            video,
            video.videoWidth,
            video.videoHeight,
            rawFaceLms,
            this.sampleCanvas
          )
        : activeSubject.colorStats;

      // Mode B Visible Human Layer (Head, Hair, Ears, Neck, Shoulders, Visible Torso/Arms/Hands/Legs)
      if (builtBody && options.studioMode === 'full-human') {
        if (!activeSubject.bodyTexture) {
          activeSubject.bodyTexture = this.uploadTexture(
            gl,
            activeSubject.segmentedBodyCanvas
          );
        }
        if (activeSubject.bodyTexture) {
          this.drawMeshLayer(
            gl,
            activeSubject.bodyTexture,
            builtBody.mesh.livePositionsNDC,
            builtBody.mesh.refUVs,
            builtBody.mesh.vertexAlphas,
            builtBody.mesh.indices,
            options.blendingStrength / 100,
            options.lightingAdaptation / 100,
            activeSubject.colorStats,
            liveStats,
            options.compareMode,
            true
          );
        }
      }

      // 468-landmark Facial Expression Transfer Layer in native 1:1 webcam coordinates
      if (this.smoothedFaceLandmarks && activeSubject.meshIndices.length > 0) {
        if (!activeSubject.faceTexture) {
          activeSubject.faceTexture = this.uploadTexture(gl, activeSubject.faceImage);
        }
        const anchorCam = this.smoothedFaceLandmarks[NOSE_BRIDGE_INDEX];
        const posNDC = new Float32Array(468 * 2);
        for (let i = 0; i < 468; i++) {
          const pt = this.smoothedFaceLandmarks[i];
          const nx = anchorCam.x + (pt.x - anchorCam.x) * alignScale;
          const ny = anchorCam.y + (pt.y - anchorCam.y) * alignScale;
          posNDC[i * 2] = nx * 2.0 - 1.0;
          posNDC[i * 2 + 1] = 1.0 - ny * 2.0;
        }
        if (activeSubject.faceTexture) {
          this.drawMeshLayer(
            gl,
            activeSubject.faceTexture,
            posNDC,
            activeSubject.uvCoords,
            activeSubject.featherWeights,
            activeSubject.meshIndices,
            options.blendingStrength / 100,
            options.lightingAdaptation / 100,
            activeSubject.colorStats,
            liveStats,
            options.compareMode,
            false
          );
        }
      }
    }

    gl.bindVertexArray(null);

    if (options.showPoseOverlay && this.smoothedPoseLandmarks) {
      this.drawDebugOverlayOnCanvas(
        canvas,
        this.smoothedPoseLandmarks,
        leftHandCenter,
        rightHandCenter
      );
    }

    const latencyMs = performance.now() - start;

    return {
      latencyMs,
      faceDetected,
      trackingConfidence: faceDetected || poseDetected ? 0.96 : 0,
      headYawDeg,
      headPitchDeg,
      headRollDeg,
      blinkLeft,
      blinkRight,
      jawOpen,
      smileScore,
      poseDetected,
      poseKeypointCount,
      handsDetectedCount,
      segmentationActive,
      backgroundPreservedPct,
      activeReferenceAngle: this.activeAngle,
      backendLabel:
        options.engineMode === 'remote-onnx'
          ? 'External GPU Synthesis Backend'
          : this.backendLabel,
      visibleBodyZones,
      outputWidth: canvas.width,
      outputHeight: canvas.height,
    };
  }

  private drawDebugOverlayOnCanvas(
    glCanvas: HTMLCanvasElement,
    poseCam: Point2D[],
    leftHandCam: Point2D | null,
    rightHandCam: Point2D | null
  ): void {
    this.overlayCanvas.width = glCanvas.width;
    this.overlayCanvas.height = glCanvas.height;
    const ctx = this.overlayCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, glCanvas.width, glCanvas.height);

    const connections: Array<[number, number]> = [
      [11, 12], [11, 23], [12, 24], [23, 24],
      [11, 13], [13, 15], [12, 14], [14, 16],
      [23, 25], [25, 27], [24, 26], [26, 28],
    ];
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.9)';
    ctx.lineWidth = 3;
    for (const [a, b] of connections) {
      const pa = poseCam[a];
      const pb = poseCam[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo(pa.x * glCanvas.width, pa.y * glCanvas.height);
      ctx.lineTo(pb.x * glCanvas.width, pb.y * glCanvas.height);
      ctx.stroke();
    }

    ctx.fillStyle = '#3B82F6';
    for (const pt of [leftHandCam, rightHandCam]) {
      if (!pt) continue;
      ctx.beginPath();
      ctx.arc(pt.x * glCanvas.width, pt.y * glCanvas.height, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  public getLatestOverlayCanvas(): HTMLCanvasElement {
    return this.overlayCanvas;
  }

  private async triggerRemoteSynthesisFrame(
    video: HTMLVideoElement,
    options: LiveRenderOptions,
    poseLandmarks: NormalizedLandmark[],
    faceLandmarks: NormalizedLandmark[],
    handLandmarks: Point2D[],
    visibleBodyZones: string[]
  ): Promise<void> {
    const now = performance.now();
    if (this.remoteInFlight || now - this.lastRemoteFrameAt < 80) return;
    this.remoteInFlight = true;
    this.lastRemoteFrameAt = now;

    try {
      const offscreen = document.createElement('canvas');
      offscreen.width = Math.min(768, video.videoWidth);
      offscreen.height = Math.round(
        (video.videoHeight / Math.max(1, video.videoWidth)) * offscreen.width
      );
      const ctx = offscreen.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, offscreen.width, offscreen.height);
      const frameDataUrl = offscreen.toDataURL('image/jpeg', 0.82);

      const referenceImages = Array.from(this.subjectViews.values()).map((v) => ({
        id: v.id,
        angle: v.angle,
        framingType: v.framingType,
        dataUrl: v.faceImage.src,
      }));

      const response = await fetch('/api/inference/human-replace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpointOverride: options.inferenceEndpoint || undefined,
          frameDataUrl,
          cleanBackgroundDataUrl: this.cleanBgInitialized
            ? this.cleanBgCanvas.toDataURL('image/jpeg', 0.8)
            : undefined,
          segmentationMaskDataUrl: this.liveMaskCanvas.toDataURL('image/png'),
          poseLandmarks,
          handLandmarks,
          faceLandmarks: faceLandmarks.slice(0, 68),
          referenceImages,
          frameIndex: this.frameCounter,
          qualityMode: options.qualityMode,
          studioMode: options.studioMode,
          visibleBodyZones,
        }),
      });

      if (response.ok) {
        const json = await response.json();
        if (typeof json.synthesizedFrameDataUrl === 'string') {
          const img = new Image();
          await new Promise<void>((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej(new Error('Invalid remote synthesized frame'));
            img.src = json.synthesizedFrameDataUrl;
          });
          const bmp = await createImageBitmap(img);
          this.remoteBitmap?.close();
          this.remoteBitmap = bmp;
        }
      }
    } catch {
      // Remote backend errors reported via Settings & Capabilities status
    } finally {
      this.remoteInFlight = false;
    }
  }

  public dispose(): void {
    this.remoteBitmap?.close();
    this.remoteBitmap = null;
    this.subjectViews.clear();
    this.smoothedFaceLandmarks = null;
    this.smoothedPoseLandmarks = null;
    this.cleanBgInitialized = false;
    this.prevMaskFloats = null;
  }
}
