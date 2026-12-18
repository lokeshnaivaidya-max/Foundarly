import { Sparkles, X } from 'lucide-react';
import { useNewYearTheme } from '@/contexts/NewYearThemeContext';

/**
 * Development-only indicator & quick toggle shown ONLY when New Year 2027 Preview Mode is enabled.
 * Completely stripped / unavailable in production builds (`import.meta.env.DEV === false`).
 */
export default function NewYearDevPreviewControl() {
  const { isDevMode, isPreviewActive, isCelebrationVisible, disablePreview } = useNewYearTheme();

  if (!isDevMode || !isPreviewActive || isCelebrationVisible) {
    return null;
  }

  return (
    <div
      role="status"
      aria-label="New Year 2027 Development Preview Active"
      className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-300/35 bg-[#060B19]/95 px-3 py-1.5 text-xs text-amber-100 shadow-lg"
    >
      <Sparkles className="h-3.5 w-3.5 text-amber-300 shrink-0" aria-hidden="true" />
      <span className="font-medium whitespace-nowrap">2027 Preview</span>
      <button
        type="button"
        onClick={disablePreview}
        aria-label="Exit New Year 2027 preview"
        className="inline-flex items-center gap-1 rounded-full bg-amber-300/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-300/25 transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-amber-300"
      >
        <X className="h-3 w-3" aria-hidden="true" />
        <span>Restore Original</span>
      </button>
    </div>
  );
}
