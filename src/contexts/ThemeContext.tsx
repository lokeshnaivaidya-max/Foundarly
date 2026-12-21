import { createContext, useContext, useEffect, useLayoutEffect, useState, ReactNode } from 'react';
import { settingsService } from '@/services/settings';
import { secureLog } from '@/utils/security';

export type Theme = 'dark' | 'light';

interface ThemeContextType {
  theme: Theme;
  /** Sets the personal client theme preference (saved in localStorage) */
  setTheme: (theme: Theme) => void;
  /** Admin-only: sets the global fallback theme for the platform */
  setGlobalTheme?: (theme: Theme) => Promise<void>;
  /** Re-applies the current user theme to the DOM (used when temporary themes deactivate) */
  reapplyTheme: () => void;
  /** Temporary in-memory choice; leaves the saved normal theme untouched. */
  setSeasonalThemeActive: (active: boolean) => void;
  loading: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const LOCAL_STORAGE_KEY = 'foundarly_theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [normalTheme, setThemeState] = useState<Theme>(() => {
    // 1. Initial fast synchronous read from client storage to avoid flash of wrong theme
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (stored === 'dark' || stored === 'light') {
          return stored;
        }
      } catch {
        // LocalStorage may be blocked in strict sandboxes
      }
    }
    return 'light';
  });

  const [loading, setLoading] = useState(false);
  const [seasonalActive, setSeasonalThemeActive] = useState(false);
  const [seasonalTheme, setSeasonalTheme] = useState<Theme>('light');
  const theme = seasonalActive ? seasonalTheme : normalTheme;

  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!seasonalActive) setSeasonalTheme('light');
  }, [seasonalActive]);

  useEffect(() => {
    initializeTheme();
  }, []);

  const initializeTheme = async () => {
    if (typeof window === 'undefined') return;

    // If user already has an explicit preference in localStorage, respect it
    try {
      const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (stored === 'dark' || stored === 'light') {
        setThemeState(stored);
        return;
      }
    } catch {
      // Ignore
    }

    // Otherwise, check for platform-level default from public site_settings
    try {
      const settings = await settingsService.getAll();
      const themeSetting = settings.find(s => s.setting_key === 'site_theme');
      if (themeSetting?.setting_value === 'dark' || themeSetting?.setting_value === 'light') {
        const defaultTheme = themeSetting.setting_value as Theme;
        setThemeState(defaultTheme);
      }
    } catch {
      // Safe fallback: default light theme
    }
  };

  /**
   * Per-User theme switch: Changes theme immediately in document and preserves in localStorage.
   * Does NOT make unauthorized mutations to global database settings.
   */
  const setTheme = (newTheme: Theme) => {
    if (seasonalActive) {
      setSeasonalTheme(newTheme);
      applyTheme(newTheme);
      return;
    }
    saveNormalTheme(newTheme);
  };

  const saveNormalTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
    applyTheme(newTheme);

    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, newTheme);
    } catch (err) {
      secureLog.warn('Failed to save theme to localStorage:', err);
    }
  };

  /**
   * Privileged: Updates the platform default theme in site_settings (Admin Settings portal only)
   */
  const setGlobalTheme = async (newTheme: Theme) => {
    saveNormalTheme(newTheme);
    if (seasonalActive) setSeasonalTheme(newTheme);
    try {
      await settingsService.upsert('site_theme', newTheme);
    } catch (error) {
      secureLog.error('Error saving global theme in database:', error);
      throw error;
    }
  };

  const applyTheme = (targetTheme: Theme, _force: boolean = false) => {
    const root = document.documentElement;
    root.classList.toggle('dark', targetTheme === 'dark');
    root.style.colorScheme = targetTheme;

    if (targetTheme === 'dark') {
      // Dark theme with gold accents
      root.style.setProperty('--background', '240 6% 7%');
      root.style.setProperty('--foreground', '40 20% 92%');
      root.style.setProperty('--card', '240 5% 10%');
      root.style.setProperty('--card-foreground', '40 20% 92%');
      root.style.setProperty('--popover', '240 5% 10%');
      root.style.setProperty('--popover-foreground', '40 20% 92%');
      root.style.setProperty('--primary', '45 100% 58%');
      root.style.setProperty('--primary-foreground', '240 6% 7%');
      root.style.setProperty('--secondary', '240 4% 16%');
      root.style.setProperty('--secondary-foreground', '40 15% 80%');
      root.style.setProperty('--muted', '240 4% 14%');
      root.style.setProperty('--muted-foreground', '240 6% 74%');
      root.style.setProperty('--accent', '45 80% 50%');
      root.style.setProperty('--accent-foreground', '240 6% 7%');
      root.style.setProperty('--border', '240 4% 18%');
      root.style.setProperty('--input', '240 4% 18%');
      root.style.setProperty('--ring', '45 100% 58%');
      root.style.setProperty('--gold-glow', '45 100% 50%');
      root.style.setProperty('--gold-muted', '45 60% 40%');
      root.style.setProperty('--surface-elevated', '240 5% 12%');

      // Sidebar colors for dark theme
      root.style.setProperty('--sidebar-background', '240 6% 7%');
      root.style.setProperty('--sidebar-foreground', '40 20% 92%');
      root.style.setProperty('--sidebar-primary', '45 100% 58%');
      root.style.setProperty('--sidebar-primary-foreground', '240 6% 7%');
      root.style.setProperty('--sidebar-accent', '240 4% 14%');
      root.style.setProperty('--sidebar-accent-foreground', '40 20% 92%');
      root.style.setProperty('--sidebar-border', '240 4% 18%');
      root.style.setProperty('--sidebar-ring', '45 100% 58%');
    } else {
      // Light theme with yellow accents
      root.style.setProperty('--background', '48 100% 98%');
      root.style.setProperty('--foreground', '40 10% 15%');
      root.style.setProperty('--card', '0 0% 100%');
      root.style.setProperty('--card-foreground', '40 10% 15%');
      root.style.setProperty('--popover', '0 0% 100%');
      root.style.setProperty('--popover-foreground', '40 10% 15%');
      root.style.setProperty('--primary', '45 100% 50%');
      root.style.setProperty('--primary-foreground', '0 0% 100%');
      root.style.setProperty('--secondary', '48 100% 95%');
      root.style.setProperty('--secondary-foreground', '40 10% 15%');
      root.style.setProperty('--muted', '48 50% 92%');
      root.style.setProperty('--muted-foreground', '40 12% 33%');
      root.style.setProperty('--accent', '45 100% 55%');
      root.style.setProperty('--accent-foreground', '0 0% 100%');
      root.style.setProperty('--border', '45 30% 85%');
      root.style.setProperty('--input', '45 30% 85%');
      root.style.setProperty('--ring', '45 100% 50%');
      root.style.setProperty('--gold-glow', '45 100% 50%');
      root.style.setProperty('--gold-muted', '45 60% 40%');
      root.style.setProperty('--surface-elevated', '48 100% 96%');

      // Sidebar colors for light theme
      root.style.setProperty('--sidebar-background', '0 0% 100%');
      root.style.setProperty('--sidebar-foreground', '40 10% 15%');
      root.style.setProperty('--sidebar-primary', '45 100% 50%');
      root.style.setProperty('--sidebar-primary-foreground', '0 0% 100%');
      root.style.setProperty('--sidebar-accent', '48 100% 95%');
      root.style.setProperty('--sidebar-accent-foreground', '40 10% 15%');
      root.style.setProperty('--sidebar-border', '45 30% 85%');
      root.style.setProperty('--sidebar-ring', '45 100% 50%');
    }
  };

  const reapplyTheme = () => {
    applyTheme(theme, true);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, setGlobalTheme, reapplyTheme, setSeasonalThemeActive, loading }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

