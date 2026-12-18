import { X } from 'lucide-react';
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
      className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg border border-border bg-card/95 backdrop-blur-md px-3 py-1.5 text-xs text-foreground shadow-lg"
    >
      <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-emerald-600 dark:bg-emerald-500 shrink-0" />
      <span className="font-semibold whitespace-nowrap">2027 Preview</span>
      <button
        type="button"
        onClick={disablePreview}
        aria-label="Exit New Year 2027 preview"
        className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-secondary/80 transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-primary"
      >
        <X className="h-3 w-3" aria-hidden="true" />
        <span>Restore Original</span>
      </button>
    </div>
  );
}
