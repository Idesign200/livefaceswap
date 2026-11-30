import React from 'react';
import { Aperture, Play, Square, Upload } from 'lucide-react';
import { StudioView } from '../types/studio';

interface StudioTopBarProps {
  activeView: StudioView;
  swapActive: boolean;
  cameraActive: boolean;
  hasSelectedFace: boolean;
  onQuickStartSwap: () => void;
  onStopSwap: () => void;
  onOpenUpload: () => void;
}

const VIEW_TITLES: Record<StudioView, string> = {
  overview: 'Overview',
  'live-studio': 'Live Face Swap',
  'face-library': 'Face Library',
  recording: 'Video Recording',
  'virtual-camera': 'Virtual Camera',
  settings: 'Settings',
  account: 'Account',
};

export const StudioTopBar: React.FC<StudioTopBarProps> = ({
  activeView,
  swapActive,
  hasSelectedFace,
  onQuickStartSwap,
  onStopSwap,
  onOpenUpload,
}) => {
  return (
    <header className="sticky top-0 z-30 pt-safe px-safe bg-white/95 dark:bg-[#0D0F16]/95 backdrop-blur-md border-b border-zinc-200 dark:border-white/[0.08] shrink-0">
      <div className="h-[52px] lg:h-16 px-4 lg:px-6 flex items-center justify-between gap-4 lg:gap-8">
      <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
        <div className="lg:hidden w-7 h-7 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white shrink-0">
          <Aperture className="w-3.5 h-3.5" />
        </div>
        <span className="hidden lg:inline text-sm font-medium text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
          FaceStudio AI
        </span>
        <span className="hidden lg:inline text-zinc-300 dark:text-zinc-700" aria-hidden="true">
          /
        </span>
        <h1 className="text-sm lg:text-base font-display font-semibold text-zinc-900 dark:text-white truncate">
          {VIEW_TITLES[activeView]}
        </h1>
      </div>

      <div className="flex items-center gap-2 lg:gap-3 shrink-0">
        {activeView !== 'live-studio' && (
          <button
            type="button"
            onClick={onOpenUpload}
            className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-zinc-300 dark:border-white/15 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Face
          </button>
        )}

        {swapActive ? (
          <button
            type="button"
            onClick={onStopSwap}
            className="inline-flex items-center gap-1.5 px-3 lg:px-4 py-2 min-h-[36px] lg:min-h-0 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span className="sm:hidden">Stop</span>
            <span className="hidden sm:inline">Stop Face Swap</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onQuickStartSwap}
            className="inline-flex items-center gap-1.5 px-3 lg:px-4 py-2 min-h-[36px] lg:min-h-0 rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white transition-all whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span className="sm:hidden">{hasSelectedFace ? 'Start Swap' : 'Studio'}</span>
            <span className="hidden sm:inline">
              {hasSelectedFace ? 'Start Face Swap' : 'Open Live Studio'}
            </span>
          </button>
        )}
      </div>
      </div>
    </header>
  );
};
