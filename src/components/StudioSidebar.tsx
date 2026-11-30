import React, { useState } from 'react';
import {
  LayoutDashboard,
  Sparkles,
  Users,
  Video,
  Cast,
  Settings,
  UserCircle2,
  Aperture,
  Menu,
  X,
} from 'lucide-react';
import { StudioView } from '../types/studio';

interface StudioSidebarProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  cameraActive: boolean;
  swapActive: boolean;
  recordingActive: boolean;
  userEmail?: string | null;
}

const NAV_ITEMS: Array<{
  id: StudioView;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'live-studio', label: 'Live Face Swap', shortLabel: 'Live Swap', icon: Sparkles },
  { id: 'face-library', label: 'Face Library', shortLabel: 'Faces', icon: Users },
  { id: 'recording', label: 'Video Recording', shortLabel: 'Record', icon: Video },
  { id: 'virtual-camera', label: 'Virtual Camera', shortLabel: 'Virtual Cam', icon: Cast },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
  { id: 'account', label: 'Account', shortLabel: 'Account', icon: UserCircle2 },
];

const MOBILE_PRIMARY_TABS: StudioView[] = [
  'overview',
  'live-studio',
  'face-library',
  'recording',
];

export const StudioSidebar: React.FC<StudioSidebarProps> = ({
  activeView,
  onSelectView,
  cameraActive,
  swapActive,
  recordingActive,
  userEmail,
}) => {
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const isMoreActive =
    activeView === 'virtual-camera' ||
    activeView === 'settings' ||
    activeView === 'account';

  const handleMobileSelect = (view: StudioView) => {
    onSelectView(view);
    setMoreSheetOpen(false);
  };

  return (
    <>
      {/* Desktop Sidebar (lg and up) */}
      <aside className="hidden lg:flex w-60 shrink-0 border-r border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#0D0F16] flex-col justify-between select-none">
        <div>
          <div className="h-16 px-5 flex items-center gap-2.5 border-b border-zinc-200 dark:border-white/[0.08]">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white shrink-0">
              <Aperture className="w-4 h-4" />
            </div>
            <span className="font-display font-bold text-[15px] tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0">
              FaceStudio AI
            </span>
          </div>

          <nav className="p-3 space-y-1" aria-label="Studio Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    isActive
                      ? 'bg-violet-600/12 text-violet-700 dark:bg-violet-500/15 dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-violet-600 dark:text-violet-400' : ''
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'live-studio' && swapActive && (
                    <span className="w-2 h-2 rounded-full bg-blue-500" title="Live swap running" />
                  )}
                  {item.id === 'recording' && recordingActive && (
                    <span className="w-2 h-2 rounded-full bg-rose-500" title="Recording active" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-zinc-200 dark:border-white/[0.08] space-y-2 text-xs">
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
            <span>Camera</span>
            <span
              className={`font-medium ${
                cameraActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500'
              }`}
            >
              {cameraActive ? 'Active' : 'Off'}
            </span>
          </div>
          <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400">
            <span>Face Swap</span>
            <span
              className={`font-medium ${
                swapActive ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-500'
              }`}
            >
              {swapActive ? 'Running' : 'Standby'}
            </span>
          </div>
          <div className="pt-2 border-t border-zinc-200 dark:border-white/[0.06] truncate text-zinc-500 dark:text-zinc-400">
            {userEmail ? userEmail : 'Local Studio Session'}
          </div>
        </div>
      </aside>

      {/* Mobile Bottom Sheet for More Sections (Virtual Camera, Settings, Account) */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end"
          onClick={() => setMoreSheetOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More Studio Views"
        >
          <div
            className="w-full rounded-t-3xl bg-white dark:bg-[#131620] border-t border-zinc-200 dark:border-white/10 p-4 pb-8 pb-safe space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mb-2" />
            <div className="flex items-center justify-between px-1">
              <span className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
                Studio Menu
              </span>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                aria-label="Close studio menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1">
              {NAV_ITEMS.filter((i) => !MOBILE_PRIMARY_TABS.includes(i.id)).map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleMobileSelect(item.id)}
                    className={`w-full min-h-[48px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                      active
                        ? 'bg-violet-600/15 text-violet-600 dark:text-white'
                        : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-5 h-5 text-violet-500" />
                      <span>{item.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-zinc-200 dark:border-white/[0.08] flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 px-1">
              <span>
                Camera: <strong className="text-zinc-900 dark:text-white">{cameraActive ? 'Active' : 'Off'}</strong>
              </span>
              <span>
                Swap: <strong className="text-zinc-900 dark:text-white">{swapActive ? 'Running' : 'Standby'}</strong>
              </span>
              <span className="truncate max-w-[140px]">
                {userEmail || 'Local Session'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar (< lg) with iPhone 15 Plus Home Indicator Safe Area */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe px-safe bg-white/95 dark:bg-[#0D0F16]/95 backdrop-blur-md border-t border-zinc-200 dark:border-white/[0.08] grid grid-cols-5 items-center"
        aria-label="Mobile Navigation"
      >
        {MOBILE_PRIMARY_TABS.map((tabId) => {
          const item = NAV_ITEMS.find((n) => n.id === tabId)!;
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleMobileSelect(item.id)}
              className={`h-14 min-h-[44px] flex flex-col items-center justify-center gap-0.5 relative transition-colors ${
                isActive
                  ? 'text-violet-600 dark:text-violet-400'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {item.id === 'live-studio' && swapActive && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-blue-500" />
                )}
                {item.id === 'recording' && recordingActive && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </div>
              <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                {item.shortLabel}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreSheetOpen(true)}
          className={`h-14 min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isMoreActive || moreSheetOpen
              ? 'text-violet-600 dark:text-violet-400'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
            More
          </span>
        </button>
      </nav>
    </>
  );
};
