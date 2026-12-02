import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'homyx_theme';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') {
      return stored;
    }
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage read errors in restricted iframe contexts
  }
  return 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(resolveInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        setTheme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme harus digunakan di dalam ThemeProvider');
  }
  return ctx;
}

interface ThemeToggleButtonProps {
  variant?: 'sidebar' | 'compact' | 'dark-header';
  className?: string;
}

export function ThemeToggleButton({
  variant = 'sidebar',
  className = '',
}: ThemeToggleButtonProps) {
  const { isDark, toggleTheme } = useTheme();
  const actionLabel = isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap';

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={actionLabel}
        aria-pressed={isDark}
        title={isDark ? 'Mode Terang' : 'Mode Gelap'}
        className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0 ${className}`}
      >
        {isDark ? (
          <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
        ) : (
          <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
        )}
      </button>
    );
  }

  if (variant === 'dark-header') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        aria-label={actionLabel}
        title={isDark ? 'Mode Terang' : 'Mode Gelap'}
        onClick={toggleTheme}
        className={`inline-flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
      >
        {isDark ? (
          <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
        ) : (
          <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-200 shrink-0" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">{isDark ? 'Mode Gelap' : 'Mode Terang'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={actionLabel}
      onClick={toggleTheme}
      className={`w-full min-h-[42px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 transition-colors cursor-pointer ${className}`}
    >
      <span className="inline-flex items-center gap-2 whitespace-nowrap min-w-0">
        {isDark ? (
          <Sun className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
        ) : (
          <Moon className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{isDark ? 'Mode Gelap' : 'Mode Terang'}</span>
      </span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          isDark
            ? 'bg-emerald-600 border-emerald-500'
            : 'bg-slate-300 border-slate-400/70'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            isDark ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}
