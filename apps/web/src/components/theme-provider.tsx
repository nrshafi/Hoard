import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ScriptOnce } from '@tanstack/react-router';

export type Theme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const DEFAULT_STORAGE_KEY = 'hoard-theme';

interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'system',
  resolvedTheme: 'light',
  setTheme: () => {},
});

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

function readStored(storageKey: string, fallback: Theme): Theme {
  try {
    const stored = localStorage.getItem(storageKey);
    return isTheme(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

function systemTheme(): ResolvedTheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme: Theme): ResolvedTheme {
  const resolved = theme === 'system' ? systemTheme() : theme;
  const root = document.documentElement;
  root.classList.remove('light', 'dark');
  root.classList.add(resolved);
  root.style.colorScheme = resolved;
  return resolved;
}

/**
 * Inline script for <head>: sets the `light`/`dark` class before first paint so there is no flash.
 * It is emitted through TanStack's <ScriptOnce>, which stamps the per-request CSP nonce on it.
 */
function themeScript(storageKey: string, fallback: Theme): string {
  return (
    `(function(){try{var t=null;try{t=localStorage.getItem(${JSON.stringify(storageKey)})}catch(_){}` +
    `if(t!=='light'&&t!=='dark'&&t!=='system')t=${JSON.stringify(fallback)};` +
    `var r=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;` +
    `var e=document.documentElement;e.classList.remove('light','dark');e.classList.add(r);e.style.colorScheme=r}catch(_){}})()`
  );
}

export function ThemeProvider({
  children,
  defaultTheme = 'system',
  storageKey = DEFAULT_STORAGE_KEY,
}: {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
}) {
  const [theme, setThemeState] = useState<Theme>(defaultTheme);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('light');

  // Sync with what the inline script already applied (runs once on the client after hydration).
  useEffect(() => {
    const initial = readStored(storageKey, defaultTheme);
    setThemeState(initial);
    setResolvedTheme(applyTheme(initial));
  }, [defaultTheme, storageKey]);

  // Follow OS changes while in "system" mode.
  useEffect(() => {
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setResolvedTheme(applyTheme('system'));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = useCallback(
    (next: Theme) => {
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // Storage can be blocked (private mode); the theme still applies for this page.
      }
      setThemeState(next);
      setResolvedTheme(applyTheme(next));
    },
    [storageKey],
  );

  const value = useMemo(() => ({ theme, resolvedTheme, setTheme }), [theme, resolvedTheme, setTheme]);

  return (
    <ThemeContext value={value}>
      <ScriptOnce>{themeScript(storageKey, defaultTheme)}</ScriptOnce>
      {children}
    </ThemeContext>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
