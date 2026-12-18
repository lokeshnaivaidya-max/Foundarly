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
  disablePreview: () => void;
  togglePreview: () => void;
}

const NewYearThemeContext = createContext<NewYearThemeContextValue | undefined>(undefined);

const IS_DEV = Boolean(import.meta.env.DEV);
const defaultClock = () => new Date();

const NEW_YEAR_CSS_VARS: Record<string, string> = {
  '--background': '222 42% 7%',
  '--foreground': '42 38% 94%',
  '--card': '222 32% 11%',
  '--card-foreground': '42 38% 94%',
  '--popover': '222 32% 11%',
  '--popover-foreground': '42 38% 94%',
  '--primary': '43 74% 62%',
  '--primary-foreground': '222 45% 8%',
  '--secondary': '222 25% 16%',
  '--secondary-foreground': '42 25% 88%',
  '--muted': '222 24% 14%',
  '--muted-foreground': '222 14% 72%',
  '--accent': '38 78% 54%',
  '--accent-foreground': '222 45% 8%',
  '--border': '42 35% 24%',
  '--input': '222 24% 20%',
  '--ring': '43 74% 62%',
  '--gold-glow': '43 85% 65%',
  '--gold-muted': '40 45% 46%',
  '--surface-elevated': '222 30% 13%',
  '--sidebar-background': '222 42% 7%',
  '--sidebar-foreground': '42 38% 94%',
  '--sidebar-primary': '43 74% 62%',
  '--sidebar-primary-foreground': '222 45% 8%',
  '--sidebar-accent': '222 24% 14%',
  '--sidebar-accent-foreground': '42 38% 94%',
  '--sidebar-border': '42 35% 24%',
  '--sidebar-ring': '43 74% 62%',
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

  // Re-evaluate when URL search changes (e.g., ?newyear-preview=true or =false)
  useEffect(() => {
    setState(computeState(location.search));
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

  return (
    <NewYearThemeContext.Provider
      value={{
        isNewYearActive: state.isActive,
        isScheduledActive: state.isScheduledActive,
        isPreviewActive: state.isPreviewActive,
        isDevMode: IS_DEV,
        disablePreview,
        togglePreview,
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
      disablePreview: () => {},
      togglePreview: () => {},
    };
  }
  return ctx;
}
