import { create } from 'zustand';
import { theme } from 'antd';
import { flushSync } from 'react-dom';

export const THEMES = {
  LIGHT: 'light',
  DARK: 'dark',
};

const STORAGE_KEY = 'skyline_theme';

const readTheme = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
  } catch {
    return THEMES.LIGHT;
  }
};

const applyBodyClass = (value) => {
  if (typeof document !== 'undefined') document.body.classList.toggle('dark-mode', value === THEMES.DARK);
};

let switchTimer;

const initialTheme = readTheme();
applyBodyClass(initialTheme);

export const useThemeStore = create((set, get) => ({
  currentTheme: initialTheme,

  setTheme: (newTheme) => {
    const value = newTheme === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
    if (value === get().currentTheme) return;
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // private mode / blocked storage: the choice lasts for this session only
    }
    const apply = () => {
      // render synchronously so the transition snapshots the finished new theme
      flushSync(() => set({ currentTheme: value }));
      applyBodyClass(value);
    };
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      apply();
    } else if (document.startViewTransition) {
      document.startViewTransition(apply);
    } else {
      const root = document.documentElement;
      root.classList.add('theme-switching');
      apply();
      clearTimeout(switchTimer);
      switchTimer = setTimeout(() => root.classList.remove('theme-switching'), 360);
    }
  },

  toggleTheme: () => get().setTheme(get().currentTheme === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK),

  getAntdThemeConfig: () => {
    if (get().currentTheme === THEMES.DARK) {
      return {
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#3d8bff', // Skyline blue (#0068ff) lifted for contrast on dark surfaces
          colorInfo: '#38bdf8',
          colorSuccess: '#10b981',
          colorWarning: '#f59e0b',
          colorError: '#ef4444',
          colorBgBase: '#090d16',
          colorBgContainer: '#111827',
          colorBgElevated: '#1f2937',
          colorBorder: '#1f293d',
          borderRadius: 8,
          fontFamily: "'Inter', sans-serif",
        },
      };
    }
    return {
      algorithm: theme.defaultAlgorithm,
      token: {
        colorPrimary: '#0068ff', // Skyline Console primary color from variables.less
        colorInfo: '#1677ff',
        colorSuccess: '#10b981', // Green ACTIVE
        colorWarning: '#fa8c16',
        colorError: '#ef4444',
        colorTextBase: '#0f172a',
        colorBgBase: '#ffffff',
        colorBgContainer: '#ffffff',
        colorBgLayout: '#f8fafc',
        colorBorder: '#e2e8f0',
        borderRadius: 8,
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      },
    };
  },
}));

/** True while the dark theme is active */
export const useIsDark = () => useThemeStore((s) => s.currentTheme === THEMES.DARK);
