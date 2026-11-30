import React, { useState } from 'react';
import {
  Check,
  Edit3,
  Play,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { FaceReferenceItem, FramingType, SubjectAngle } from '../types/studio';

interface FaceLibraryViewProps {
  faces: FaceReferenceItem[];
  selectedFaceId: string;
  onSelectAndLaunch: (faceId: string) => void;
  onRenameFace: (faceId: string, newName: string) => Promise<void>;
  onDeleteFace: (faceId: string) => Promise<void>;
  onOpenUpload: () => void;
}

const FRAMING_TEXT: Record<FramingType, string> = {
  face: 'Face Only',
  'half-body': 'Half Body',
  'full-body': 'Full Body',
};

const ANGLE_TEXT: Record<SubjectAngle, string> = {
  front: 'Front',
  left: 'Left',
  right: 'Right',
  back: 'Back',
};

export const FaceLibraryView: React.FC<FaceLibraryViewProps> = ({
  faces,
  selectedFaceId,
  onSelectAndLaunch,
  onRenameFace,
  onDeleteFace,
  onOpenUpload,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'body' | 'face' | 'private'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const filtered = faces.filter((face) => {
    const matchesSearch = face.name
      .toLowerCase()
      .includes(searchQuery.trim().toLowerCase());
    if (!matchesSearch) return false;
    if (filterScope === 'body') {
      return face.framingType === 'full-body' || face.framingType === 'half-body';
    }
    if (filterScope === 'face') return face.framingType === 'face';
    if (filterScope === 'private') return !face.isBuiltInSample;
    return true;
  });

  const handleConfirmRename = async (faceId: string) => {
    if (!draftName.trim()) return;
    await onRenameFace(faceId, draftName.trim());
    setEditingId(null);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-display font-bold text-zinc-900 dark:text-white">
            Subject &amp; Face Reference Library
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Manage authorized portraits, half-body, and full-body references for Mode A (Face Swap) and Mode B (Full Human Replacement).
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenUpload}
          className="inline-flex items-center gap-2 px-4 min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white transition-all whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          Upload New Reference
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter subjects & portraits..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg text-xs bg-white dark:bg-[#131620] border border-zinc-200 dark:border-white/[0.08] text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-[#131620] border border-zinc-200 dark:border-white/[0.08] overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All References' },
              { id: 'body', label: 'Full / Half Body' },
              { id: 'face', label: 'Face Only' },
              { id: 'private', label: 'My Uploads' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterScope(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filterScope === tab.id
                  ? 'bg-white dark:bg-violet-600 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Reference Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#131620] p-12 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-900 dark:text-white">
            No matching subject references found
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Upload a full-body photo for Full Human Replacement or a portrait for Face Swap.
          </p>
          <button
            type="button"
            onClick={onOpenUpload}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white"
          >
            Upload Reference Photo
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {filtered.map((face) => {
            const isSelected = face.id === selectedFaceId;
            const isEditing = editingId === face.id;
            const framingLabel = FRAMING_TEXT[face.framingType || 'face'];
            const angleLabel = ANGLE_TEXT[face.angle || 'front'];
            return (
              <article
                key={face.id}
                className={`rounded-xl overflow-hidden border bg-white dark:bg-[#131620] flex flex-col justify-between transition-colors ${
                  isSelected
                    ? 'border-violet-500 ring-1 ring-violet-500/40'
                    : 'border-zinc-200 dark:border-white/[0.08]'
                }`}
              >
                <div className="aspect-[4/5] bg-[#090A0F] relative overflow-hidden">
                  <img
                    src={face.imageDataUrl}
                    alt={face.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </div>

                <div className="p-4 space-y-3">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={draftName}
                        maxLength={80}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleConfirmRename(face.id);
                        }}
                        className="flex-1 min-w-0 px-2 py-1 rounded text-xs bg-zinc-50 dark:bg-[#0D0F16] border border-violet-500 text-zinc-900 dark:text-white focus:outline-none"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => void handleConfirmRename(face.id)}
                        className="p-1.5 rounded bg-violet-600 text-white"
                        aria-label="Save name"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                          {face.name}
                        </h3>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono mt-0.5 tabular-nums">
                          Q{face.qualityScore} · {framingLabel} · {angleLabel}
                        </div>
                      </div>
                      {!face.isBuiltInSample && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(face.id);
                            setDraftName(face.name);
                          }}
                          className="p-1 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                          title="Rename reference"
                          aria-label={`Rename ${face.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectAndLaunch(face.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Use in Live Studio
                    </button>
                    {!face.isBuiltInSample && (
                      <button
                        type="button"
                        onClick={() => void onDeleteFace(face.id)}
                        className="p-2 min-h-[38px] rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-500 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
                        title="Delete reference"
                        aria-label={`Delete ${face.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <ShieldCheck className="w-4 h-4 text-violet-500 shrink-0" />
        <span>
          Only upload photographs you own or have explicit consent to transform. Multi-angle photos sharing a subject group switch automatically when you turn your head.
        </span>
      </div>
    </div>
  );
};
