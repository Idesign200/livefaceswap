import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Move,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { FaceSwapEngine } from '../engine/FaceSwapEngine';
import {
  FaceReferenceItem,
  FaceValidationResult,
  FramingType,
  SubjectAngle,
} from '../types/studio';

interface FaceUploadModalProps {
  isOpen: boolean;
  engine: FaceSwapEngine;
  existingFaces: FaceReferenceItem[];
  onClose: () => void;
  onSaveFace: (face: {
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
  }) => Promise<void>;
}

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const FRAMING_LABELS: Record<FramingType, string> = {
  face: 'Face Only',
  'half-body': 'Half Body',
  'full-body': 'Full Body',
};

const ANGLE_OPTIONS: Array<{ id: SubjectAngle; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'left', label: 'Left Profile' },
  { id: 'right', label: 'Right Profile' },
  { id: 'back', label: 'Back View' },
];

export const FaceUploadModal: React.FC<FaceUploadModalProps> = ({
  isOpen,
  engine,
  existingFaces,
  onClose,
  onSaveFace,
}) => {
  const [dragOver, setDragOver] = useState(false);
  const [rawImage, setRawImage] = useState<HTMLImageElement | null>(null);
  const [fileMime, setFileMime] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [faceName, setFaceName] = useState('');
  const [framingMode, setFramingMode] = useState<FramingType>('full-body');
  const [angle, setAngle] = useState<SubjectAngle>('front');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [isDraggingCanvas, setIsDraggingCanvas] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<FaceValidationResult | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const subjectGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of existingFaces) {
      if (f.isBuiltInSample) continue;
      const gid = f.subjectGroupId || f.id;
      if (!map.has(gid)) {
        map.set(gid, f.name.split('·')[0].trim());
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [existingFaces]);

  const cropDims = useMemo(
    () =>
      framingMode === 'face'
        ? { width: 512, height: 512 }
        : { width: 480, height: 640 },
    [framingMode]
  );

  const resetState = useCallback(() => {
    setRawImage(null);
    setFaceName('');
    setFramingMode('full-body');
    setAngle('front');
    setSelectedGroupId('');
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
    setValidation(null);
    setConsentChecked(false);
    setFileError(null);
    setSaving(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      resetState();
    }
  }, [isOpen, resetState]);

  const drawCroppedPreview = useCallback(() => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !rawImage) return;
    const { width, height } = cropDims;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0D0F16';
    ctx.fillRect(0, 0, width, height);

    const iw = rawImage.naturalWidth || rawImage.width;
    const ih = rawImage.naturalHeight || rawImage.height;
    const baseScale =
      framingMode === 'face'
        ? Math.max(width / iw, height / ih)
        : Math.min(width / iw, height / ih);
    const scale = baseScale * zoom;
    const drawW = iw * scale;
    const drawH = ih * scale;
    const dx = (width - drawW) / 2 + offsetX;
    const dy = (height - drawH) / 2 + offsetY;

    ctx.drawImage(rawImage, dx, dy, drawW, drawH);
  }, [rawImage, cropDims, framingMode, zoom, offsetX, offsetY]);

  useEffect(() => {
    drawCroppedPreview();
  }, [drawCroppedPreview]);

  const runReferenceAnalysis = useCallback(async () => {
    if (!cropCanvasRef.current || !rawImage) return;
    setValidating(true);
    try {
      const dataUrl = cropCanvasRef.current.toDataURL('image/jpeg', 0.92);
      const testImg = new Image();
      await new Promise<void>((resolve, reject) => {
        testImg.onload = () => resolve();
        testImg.onerror = () => reject(new Error('Failed to load cropped preview'));
        testImg.src = dataUrl;
      });
      const result = await engine.analyzeReferenceImage(testImg);
      setValidation(result);
    } catch (err) {
      setValidation({
        valid: false,
        faceCount: 0,
        qualityScore: 0,
        framingType: framingMode,
        detectedParts: {
          hasFace: false,
          hasTorso: false,
          hasArms: false,
          hasLegs: false,
          hasFeet: false,
          hasClothes: false,
        },
        warnings: [],
        error: err instanceof Error ? err.message : 'Reference analysis failed.',
        symmetryScore: 0,
        brightnessScore: 0,
        coverageScore: 0,
      });
    } finally {
      setValidating(false);
    }
  }, [engine, rawImage, framingMode]);

  useEffect(() => {
    if (!rawImage) return;
    const timer = window.setTimeout(() => {
      void runReferenceAnalysis();
    }, 240);
    return () => window.clearTimeout(timer);
  }, [rawImage, zoom, offsetX, offsetY, framingMode, runReferenceAnalysis]);

  const handleFile = (file: File) => {
    setFileError(null);
    const isImageFile =
      ACCEPTED_TYPES.includes(file.type) || file.type.startsWith('image/');
    if (!isImageFile) {
      setFileError('Unsupported file type. Upload a JPG, PNG, WEBP, or iOS Photos image.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setFileError('Image is larger than 20 MB. Choose a smaller file.');
      return;
    }

    const mime: 'image/jpeg' | 'image/png' | 'image/webp' =
      file.type === 'image/png' || file.type === 'image/webp'
        ? file.type
        : 'image/jpeg';
    setFileMime(mime);
    const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Reference Subject';
    setFaceName(baseName);

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      setFramingMode(ih > iw * 1.15 ? 'full-body' : 'face');
      setRawImage(img);
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setFileError('Could not decode image file. Try choosing a JPEG/PNG photo from Photos.');
    };
    img.src = objectUrl;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cropCanvasRef.current || !validation?.valid || !consentChecked) return;
    setSaving(true);
    try {
      const outMime = fileMime === 'image/png' ? 'image/jpeg' : fileMime;
      const mimeArg = outMime === 'image/webp' ? 'image/webp' : 'image/jpeg';
      let quality = 0.88;
      let dataUrl = cropCanvasRef.current.toDataURL(mimeArg, quality);
      // Keep data URL safely below Firestore 900KB rule limit for reliable cross-device sync
      while (dataUrl.length > 820_000 && quality > 0.45) {
        quality -= 0.1;
        dataUrl = cropCanvasRef.current.toDataURL('image/jpeg', quality);
      }
      const detectedFraming = validation.framingType || framingMode;
      const finalGroupId = selectedGroupId || `subj_${Date.now()}`;
      await onSaveFace({
        name: faceName.trim() || 'Reference Subject',
        imageDataUrl: dataUrl,
        mimeType: dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
        width: cropDims.width,
        height: cropDims.height,
        qualityScore: validation.qualityScore,
        framingType: detectedFraming,
        angle,
        subjectGroupId: finalGroupId,
        consentConfirmed: true,
      });
      onClose();
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to save reference subject.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const anatomyParts = validation
    ? [
        validation.detectedParts.hasFace ? 'Face' : null,
        validation.detectedParts.hasTorso ? 'Torso' : null,
        validation.detectedParts.hasArms ? 'Arms' : null,
        validation.detectedParts.hasLegs ? 'Legs' : null,
        validation.detectedParts.hasFeet ? 'Feet' : null,
        validation.detectedParts.hasClothes ? 'Clothes' : null,
      ].filter(Boolean)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-face-title"
    >
      <div className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-[#131620] border border-zinc-200 dark:border-white/10 rounded-t-2xl sm:rounded-xl">
        <div className="sticky top-0 z-10 bg-white dark:bg-[#131620] px-5 sm:px-6 py-4 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between">
          <div>
            <h2
              id="upload-face-title"
              className="text-base font-display font-semibold text-zinc-900 dark:text-white"
            >
              Upload Subject Reference
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Face portrait, half-body, or full-body photo · Multi-angle subject sets supported
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5">
          {!rawImage ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-8 sm:p-10 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-violet-500 bg-violet-500/10'
                  : 'border-zinc-300 dark:border-white/15 hover:border-violet-500/60 bg-zinc-50 dark:bg-[#0D0F16]'
              }`}
            >
              <Upload className="w-8 h-8 text-violet-500 mx-auto mb-3" />
              <p className="text-sm font-medium text-zinc-900 dark:text-white">
                Tap to choose a face, half-body, or full-body photo, or drag & drop
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5">
                JPG, PNG, WEBP, or iPhone Photos · Upload a half-body or full-body photo matching the body parts visible in your webcam for Full Human Replacement
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                {/* Framing aspect toggle */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#0D0F16] border border-zinc-200 dark:border-white/[0.08]">
                  {(['full-body', 'half-body', 'face'] as FramingType[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setFramingMode(mode);
                        setZoom(1);
                        setOffsetX(0);
                        setOffsetY(0);
                      }}
                      className={`min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        framingMode === mode
                          ? 'bg-white dark:bg-violet-600 text-zinc-900 dark:text-white shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                      }`}
                    >
                      {FRAMING_LABELS[mode]}
                    </button>
                  ))}
                </div>

                <div
                  className={`relative mx-auto w-full rounded-xl overflow-hidden border border-zinc-200 dark:border-white/10 bg-[#090A0F] select-none touch-none ${
                    framingMode === 'face' ? 'aspect-square max-w-[300px]' : 'aspect-[3/4] max-w-[270px]'
                  }`}
                >
                  <canvas
                    ref={cropCanvasRef}
                    onMouseDown={(e) => {
                      setIsDraggingCanvas(true);
                      dragStartRef.current = {
                        x: e.clientX,
                        y: e.clientY,
                        ox: offsetX,
                        oy: offsetY,
                      };
                    }}
                    onMouseMove={(e) => {
                      if (!isDraggingCanvas || !dragStartRef.current) return;
                      setOffsetX(dragStartRef.current.ox + (e.clientX - dragStartRef.current.x));
                      setOffsetY(dragStartRef.current.oy + (e.clientY - dragStartRef.current.y));
                    }}
                    onMouseUp={() => setIsDraggingCanvas(false)}
                    onMouseLeave={() => setIsDraggingCanvas(false)}
                    onTouchStart={(e) => {
                      const t = e.touches[0];
                      if (!t) return;
                      setIsDraggingCanvas(true);
                      dragStartRef.current = {
                        x: t.clientX,
                        y: t.clientY,
                        ox: offsetX,
                        oy: offsetY,
                      };
                    }}
                    onTouchMove={(e) => {
                      const t = e.touches[0];
                      if (!t || !isDraggingCanvas || !dragStartRef.current) return;
                      setOffsetX(dragStartRef.current.ox + (t.clientX - dragStartRef.current.x));
                      setOffsetY(dragStartRef.current.oy + (t.clientY - dragStartRef.current.y));
                    }}
                    onTouchEnd={() => setIsDraggingCanvas(false)}
                    className="w-full h-full cursor-grab active:cursor-grabbing"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    {framingMode === 'face' ? (
                      <div className="w-44 h-56 rounded-full border border-dashed border-white/25" />
                    ) : (
                      <div className="w-[74%] h-[86%] rounded-2xl border border-dashed border-white/20" />
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <ZoomIn className="w-4 h-4 text-zinc-400 shrink-0" />
                  <input
                    type="range"
                    min={0.6}
                    max={2.4}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => setZoom(parseFloat(e.target.value))}
                    className="studio-slider flex-1"
                    aria-label="Crop zoom"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setOffsetX(0);
                      setOffsetY(0);
                    }}
                    className="inline-flex items-center gap-1 px-3 min-h-[38px] rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <Move className="w-3 h-3" />
                  Drag to frame {framingMode === 'face' ? 'the face inside the guide' : 'the visible person inside the frame'}
                </p>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="face-name-input"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                  >
                    Reference Name
                  </label>
                  <input
                    id="face-name-input"
                    type="text"
                    required
                    maxLength={80}
                    value={faceName}
                    onChange={(e) => setFaceName(e.target.value)}
                    placeholder="e.g. Studio Presenter · Front"
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg text-sm bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="subject-angle-select"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                    >
                      Camera Angle
                    </label>
                    <select
                      id="subject-angle-select"
                      value={angle}
                      onChange={(e) => setAngle(e.target.value as SubjectAngle)}
                      className="w-full min-h-[42px] px-2.5 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      {ANGLE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="subject-group-select"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                    >
                      Subject Group
                    </label>
                    <select
                      id="subject-group-select"
                      value={selectedGroupId}
                      onChange={(e) => setSelectedGroupId(e.target.value)}
                      className="w-full min-h-[42px] px-2.5 py-2 rounded-lg text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-zinc-300 dark:border-white/15 text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <option value="">New Subject</option>
                      {subjectGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          Attach to: {g.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#0D0F16] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-200">
                      AI Holistic Body & Face Analysis
                    </span>
                    {validating ? (
                      <span className="text-violet-500">Scanning anatomy...</span>
                    ) : validation?.valid ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {FRAMING_LABELS[validation.framingType]} · Q{validation.qualityScore}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-500 font-medium">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Check Required
                      </span>
                    )}
                  </div>

                  {validation?.error && (
                    <p className="text-xs text-rose-500">{validation.error}</p>
                  )}

                  {validation?.valid && (
                    <>
                      <div className="text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                        Detected: {anatomyParts.length > 0 ? anatomyParts.join(' · ') : 'Face'}
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-xs tabular-nums">
                        <div>
                          <div className="text-zinc-500">Symmetry</div>
                          <div className="font-mono text-zinc-900 dark:text-zinc-100">
                            {validation.symmetryScore}%
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Lighting</div>
                          <div className="font-mono text-zinc-900 dark:text-zinc-100">
                            {validation.brightnessScore}%
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Coverage</div>
                          <div className="font-mono text-zinc-900 dark:text-zinc-100">
                            {validation.coverageScore}%
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {validation?.warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-600 dark:text-amber-400 leading-relaxed">
                      {w}
                    </p>
                  ))}
                </div>

                <label className="flex items-start gap-3 p-3 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#0D0F16] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-zinc-400 text-violet-600 focus:ring-violet-500 shrink-0"
                  />
                  <span className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    <span className="font-medium text-zinc-900 dark:text-white inline-flex items-center gap-1 mr-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-violet-500" />
                      Authorization Confirmation:
                    </span>
                    I confirm this photograph is my own likeness or I have explicit consent to use it, and I will not use FaceStudio AI for deceptive impersonation or non-consensual imagery.
                  </span>
                </label>

                <button
                  type="button"
                  onClick={resetState}
                  className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white underline py-1"
                >
                  Choose a different photo
                </button>
              </div>
            </div>
          )}

          {fileError && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {fileError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-200 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[44px] rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!rawImage || !validation?.valid || !consentChecked || saving}
              className="px-4 min-h-[44px] rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:from-violet-500 hover:to-blue-500 transition-all"
            >
              {saving ? 'Saving Reference...' : 'Save Subject Reference'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
