/**
 * Foundarly New Year 2027 Temporary Theme Scheduler & Dev Preview Utilities
 *
 * Schedule (India Standard Time - Asia/Kolkata, UTC+05:30):
 * - Activates:   January 1, 2027 at 00:00:00 IST (2026-12-31T18:30:00.000Z)
 * - Deactivates: January 2, 2027 at 00:00:00 IST (2027-01-01T18:30:00.000Z)
 * - Duration:    Exactly 24 hours
 *
 * Development-only preview:
 * - Only active when `isDev === true` (never in production builds).
 * - Controlled via `?newyear-preview=true` / `?newyear-preview=false` or dev toggle.
 * - Never overrides the actual production date-based activation logic.
 */

export const NEW_YEAR_TIMEZONE = 'Asia/Kolkata';
export const NEW_YEAR_TARGET_YEAR = 2027;
export const NEW_YEAR_TARGET_MONTH = 1; // January (1-indexed)
export const NEW_YEAR_TARGET_DAY = 1;

// Exact epoch bounds for 2027-01-01 00:00:00 IST to 2027-01-02 00:00:00 IST (IST = UTC+05:30)
export const NEW_YEAR_2027_START_UTC_MS = Date.UTC(2026, 11, 31, 18, 30, 0, 0);
export const NEW_YEAR_2027_END_UTC_MS = Date.UTC(2027, 0, 1, 18, 30, 0, 0);

export const NEW_YEAR_PREVIEW_QUERY_PARAM = 'newyear-preview';
export const NEW_YEAR_PREVIEW_STORAGE_KEY = 'foundarly_newyear2027_preview_dev';

export interface ISTDateParts {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  dateStr: string;
}

/**
 * Extracts calendar date and time components in India Standard Time (Asia/Kolkata).
 */
export function getISTDateParts(referenceDate: Date = new Date()): ISTDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: NEW_YEAR_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(referenceDate);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);
  let hours = parseInt(map.hour, 10);
  if (hours === 24) hours = 0;
  const minutes = parseInt(map.minute, 10);
  const seconds = parseInt(map.second, 10);

  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hours, minutes, seconds, dateStr };
}

/**
 * Returns true if and only if `referenceDate` falls within:
 * [January 1, 2027 00:00:00 IST, January 2, 2027 00:00:00 IST).
 */
export function isNewYear2027InIST(referenceDate: Date = new Date()): boolean {
  if (!(referenceDate instanceof Date) || Number.isNaN(referenceDate.getTime())) {
    return false;
  }
  const ist = getISTDateParts(referenceDate);
  return (
    ist.year === NEW_YEAR_TARGET_YEAR &&
    ist.month === NEW_YEAR_TARGET_MONTH &&
    ist.day === NEW_YEAR_TARGET_DAY
  );
}

/**
 * Returns milliseconds until the next IST boundary (activation or deactivation),
 * or null if the 2027 New Year window has already passed.
 */
export function getMsUntilNextNewYearTransition(referenceDate: Date = new Date()): number | null {
  const nowMs = referenceDate.getTime();
  if (Number.isNaN(nowMs)) return null;

  if (nowMs < NEW_YEAR_2027_START_UTC_MS) {
    return NEW_YEAR_2027_START_UTC_MS - nowMs;
  }
  if (nowMs < NEW_YEAR_2027_END_UTC_MS) {
    return NEW_YEAR_2027_END_UTC_MS - nowMs;
  }
  return null;
}

/**
 * Parses the `?newyear-preview` query parameter.
 * Returns `true` for 'true'/'1', `false` for 'false'/'0', or `null` when absent/unrecognized.
 */
export function parseNewYearPreviewParam(search: string = ''): boolean | null {
  if (!search) return null;
  const query = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  const raw = params.get(NEW_YEAR_PREVIEW_QUERY_PARAM);
  if (raw === null) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return null;
}

export interface NewYearThemeResolution {
  /** Whether the New Year 2027 theme should currently render */
  isActive: boolean;
  /** True only when the real IST clock is on Jan 1, 2027 */
  isScheduledActive: boolean;
  /** True only in development mode when preview mode is enabled */
  isPreviewActive: boolean;
}

/**
 * Resolves whether the New Year 2027 theme is active.
 * Production builds (`isDev === false`) strictly ignore preview parameters and storage.
 */
export function resolveNewYearThemeState(options: {
  now?: Date;
  isDev: boolean;
  search?: string;
  storedPreview?: string | null;
}): NewYearThemeResolution {
  const now = options.now ?? new Date();
  const isScheduledActive = isNewYear2027InIST(now);

  if (!options.isDev) {
    return {
      isActive: isScheduledActive,
      isScheduledActive,
      isPreviewActive: false,
    };
  }

  const paramValue = parseNewYearPreviewParam(options.search ?? '');
  let isPreviewActive = false;

  if (paramValue !== null) {
    isPreviewActive = paramValue;
  } else if (options.storedPreview === 'true') {
    isPreviewActive = true;
  }

  return {
    isActive: isScheduledActive || isPreviewActive,
    isScheduledActive,
    isPreviewActive,
  };
}

export const MAX_NEW_YEAR_TIMEOUT_MS = 2_147_483_647; // ~24.8 days (max safe 32-bit setTimeout delay)

export interface NewYearSchedulerOptions<TTimer = ReturnType<typeof setTimeout>> {
  /** Injectable clock function; defaults to real system time `() => new Date()` in production. */
  clock?: () => Date;
  setTimer?: (callback: () => void, delayMs: number) => TTimer;
  clearTimer?: (timerId: TTimer) => void;
  /** Called immediately on start/refresh and automatically when an IST boundary timer fires. */
  onTick: (now: Date) => void;
}

/**
 * Production IST boundary transition scheduler.
 * Schedules automatic re-evaluation right after Jan 1, 2027 00:00:00 IST
 * and Jan 2, 2027 00:00:00 IST without requiring page reloads, cron jobs, or deploys.
 */
export function createNewYearTransitionScheduler<TTimer = ReturnType<typeof setTimeout>>(
  options: NewYearSchedulerOptions<TTimer>
) {
  const clock = options.clock ?? (() => new Date());
  const setTimer =
    options.setTimer ??
    ((cb: () => void, ms: number) => globalThis.setTimeout(cb, ms) as unknown as TTimer);
  const clearTimer =
    options.clearTimer ??
    ((id: TTimer) => globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>));

  let timerId: TTimer | undefined;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (timerId !== undefined) {
      clearTimer(timerId);
      timerId = undefined;
    }
  };

  const evaluateAndSchedule = () => {
    if (stopped) return;

    if (timerId !== undefined) {
      clearTimer(timerId);
      timerId = undefined;
    }

    const now = clock();
    options.onTick(now);

    const msUntilNext = getMsUntilNextNewYearTransition(now);
    if (msUntilNext !== null) {
      const delay = Math.min(Math.max(msUntilNext + 50, 50), MAX_NEW_YEAR_TIMEOUT_MS);
      timerId = setTimer(evaluateAndSchedule, delay);
    }
  };

  return {
    start: evaluateAndSchedule,
    refresh: evaluateAndSchedule,
    stop,
  };
}
