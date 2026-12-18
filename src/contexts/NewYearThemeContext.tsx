import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '@/contexts/ThemeContext';
import {
  NEW_YEAR_PREVIEW_QUERY_PARAM,
  NEW_YEAR_PREVIEW_STORAGE_KEY,
  createNewYearTransitionScheduler,
  parseNewYearPreviewParam,
  resolveNewYearThemeState,
} from '@/utils/newYearTheme';

interface NewYearThemeContextValue {
  isNewYearActive: boolean;
  isScheduledActive: boolean;
  isPreviewActive: boolean;
  isDevMode: boolean;
  isCelebrationVisible: boolean;
  disablePreview: () => void;
  togglePreview: () => void;
  dismissCelebration: () => void;
  replayCelebration: () => void;
}

const NewYearThemeContext = createContext<NewYearThemeContextValue | undefined>(undefined);

const IS_DEV = Boolean(import.meta.env.DEV);
const defaultClock = () => new Date();
const NEW_YEAR_ENTERED_STORAGE_KEY = 'foundarly_newyear2027_entered';

const NEW_YEAR_CSS_VARS: Record<string, string> = {
  '--background': '224 52% 5%',
  '--foreground': '42 42% 95%',
  '--card': '224 40% 9%',
  '--card-foreground': '42 38% 94%',
  '--popover': '224 42% 9%',
  '--popover-foreground': '42 38% 94%',
  '--primary': '43 76% 64%',
  '--primary-foreground': '224 55% 6%',
  '--secondary': '222 32% 14%',
  '--secondary-foreground': '216 24% 88%',
  '--muted': '223 30% 12%',
  '--muted-foreground': '216 18% 72%',
  '--accent': '38 78% 54%',
  '--accent-foreground': '224 55% 6%',
  '--border': '42 36% 24%',
  '--input': '223 28% 18%',
  '--ring': '43 76% 64%',
  '--gold-glow': '43 88% 66%',
  '--gold-muted': '40 45% 46%',
  '--surface-elevated': '224 38% 11%',
  '--sidebar-background': '224 52% 5%',
  '--sidebar-foreground': '42 38% 94%',
  '--sidebar-primary': '43 76% 64%',
  '--sidebar-primary-foreground': '224 55% 6%',
  '--sidebar-accent': '223 30% 12%',
  '--sidebar-accent-foreground': '42 38% 94%',
  '--sidebar-border': '42 36% 24%',
  '--sidebar-ring': '43 76% 64%',
};

function readStoredDevPreview(): string | null {
  if (!IS_DEV || typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(NEW_YEAR_PREVIEW_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredDevPreview(enabled: boolean): void {
  if (!IS_DEV || typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.sessionStorage.setItem(NEW_YEAR_PREVIEW_STORAGE_KEY, 'true');
    } else {
      window.sessionStorage.removeItem(NEW_YEAR_PREVIEW_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restrictions
  }
}

function readCelebrationEntered(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return true;
    }
    return window.sessionStorage.getItem(NEW_YEAR_ENTERED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeCelebrationEntered(entered: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (entered) {
      window.sessionStorage.setItem(NEW_YEAR_ENTERED_STORAGE_KEY, 'true');
    } else {
      window.sessionStorage.removeItem(NEW_YEAR_ENTERED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restrictions
  }
}

export function NewYearThemeProvider({
  children,
  clock = defaultClock,
}: {
  children: ReactNode;
  clock?: () => Date;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { reapplyTheme } = useTheme();

  const computeState = useCallback(
    (searchOverride?: string, nowOverride?: Date) => {
      const search =
        searchOverride ?? (typeof window !== 'undefined' ? window.location.search : '');

      if (IS_DEV) {
        const paramVal = parseNewYearPreviewParam(search);
        if (paramVal === true) {
          writeStoredDevPreview(true);
        } else if (paramVal === false) {
          writeStoredDevPreview(false);
        }
      }

      return resolveNewYearThemeState({
        now: nowOverride ?? clock(),
        isDev: IS_DEV,
        search,
        storedPreview: readStoredDevPreview(),
      });
    },
    [clock]
  );

  const [state, setState] = useState(() => computeState(location.search));
  const [celebrationEntered, setCelebrationEntered] = useState<boolean>(() =>
    readCelebrationEntered()
  );

  // Re-evaluate when URL search changes (e.g., ?newyear-preview=true or =false)
  useEffect(() => {
    setState(computeState(location.search));
    const params = new URLSearchParams(location.search);
    if (params.get('autostart') === '1') {
      setCelebrationEntered(true);
    } else if (IS_DEV && parseNewYearPreviewParam(location.search) === true) {
      // Fresh preview link opens the full 3D celebration unless autostart=1 is specified
      writeCelebrationEntered(false);
      setCelebrationEntered(false);
    }
  }, [location.search, computeState]);

  // Automatic IST midnight activation / deactivation boundary timer + visibility check
  useEffect(() => {
    const scheduler = createNewYearTransitionScheduler<number>({
      clock,
      setTimer: (cb, ms) => window.setTimeout(cb, ms),
      clearTimer: (id) => window.clearTimeout(id),
      onTick: (now) => {
        setState(computeState(undefined, now));
      },
    });

    scheduler.start();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        scheduler.refresh();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      scheduler.stop();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [clock, computeState]);

  // Apply or cleanly remove the temporary visual theme layer on <html>
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (state.isActive) {
      root.dataset.newyearActive = 'true';
      root.classList.add('newyear-2027', 'dark');
      root.style.colorScheme = 'dark';
      for (const [key, value] of Object.entries(NEW_YEAR_CSS_VARS)) {
        root.style.setProperty(key, value);
      }
    } else {
      delete root.dataset.newyearActive;
      root.classList.remove('newyear-2027');
      reapplyTheme();
    }
  }, [state.isActive, reapplyTheme]);

  // Clean up if provider unmounts
  useEffect(() => {
    return () => {
      const root = document.documentElement;
      if (root.dataset.newyearActive === 'true') {
        delete root.dataset.newyearActive;
        root.classList.remove('newyear-2027');
      }
    };
  }, []);

  const disablePreview = useCallback(() => {
    if (!IS_DEV) return;
    writeStoredDevPreview(false);

    const params = new URLSearchParams(location.search);
    if (params.has(NEW_YEAR_PREVIEW_QUERY_PARAM)) {
      params.delete(NEW_YEAR_PREVIEW_QUERY_PARAM);
      const nextSearch = params.toString();
      navigate(
        {
          pathname: location.pathname,
          search: nextSearch ? `?${nextSearch}` : '',
          hash: location.hash,
        },
        { replace: true }
      );
    }

    setState(
      resolveNewYearThemeState({
        now: clock(),
        isDev: IS_DEV,
        search: '',
        storedPreview: null,
      })
    );
  }, [clock, location.pathname, location.search, location.hash, navigate]);

  const togglePreview = useCallback(() => {
    if (!IS_DEV) return;
    if (state.isPreviewActive) {
      disablePreview();
    } else {
      writeStoredDevPreview(true);
      writeCelebrationEntered(false);
      setCelebrationEntered(false);
      setState(
        resolveNewYearThemeState({
          now: clock(),
          isDev: IS_DEV,
          search: `?${NEW_YEAR_PREVIEW_QUERY_PARAM}=true`,
          storedPreview: 'true',
        })
      );
    }
  }, [clock, state.isPreviewActive, disablePreview]);

  const dismissCelebration = useCallback(() => {
    writeCelebrationEntered(true);
    setCelebrationEntered(true);
  }, []);

  const replayCelebration = useCallback(() => {
    if (!state.isActive) return;
    writeCelebrationEntered(false);
    setCelebrationEntered(false);
  }, [state.isActive]);

  const isLandingRoute =
    location.pathname === '/' ||
    location.pathname === '/home' ||
    location.pathname === '/consultants';
  const isCelebrationVisible = state.isActive && isLandingRoute && !celebrationEntered;

  return (
    <NewYearThemeContext.Provider
      value={{
        isNewYearActive: state.isActive,
        isScheduledActive: state.isScheduledActive,
        isPreviewActive: state.isPreviewActive,
        isDevMode: IS_DEV,
        isCelebrationVisible,
        disablePreview,
        togglePreview,
        dismissCelebration,
        replayCelebration,
      }}
    >
      {children}
    </NewYearThemeContext.Provider>
  );
}

export function useNewYearTheme(): NewYearThemeContextValue {
  const ctx = useContext(NewYearThemeContext);
  if (!ctx) {
    return {
      isNewYearActive: false,
      isScheduledActive: false,
      isPreviewActive: false,
      isDevMode: false,
      isCelebrationVisible: false,
      disablePreview: () => {},
      togglePreview: () => {},
      dismissCelebration: () => {},
      replayCelebration: () => {},
    };
  }
  return ctx;
}
