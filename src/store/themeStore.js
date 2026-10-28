import { create } from 'zustand';
import { theme } from 'antd';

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

const initialTheme = readTheme();
applyBodyClass(initialTheme);

export const useThemeStore = create((set, get) => ({
  currentTheme: initialTheme,

  setTheme: (newTheme) => {
    const value = newTheme === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
    set({ currentTheme: value });
    applyBodyClass(value);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // private mode / blocked storage: the choice lasts for this session only
    }
  },

  toggleTheme: () => get().setTheme(get().currentTheme === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK),

  getAntdThemeConfig: () => {
    if (get().currentTheme === THEMES.DARK) {
      return {
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#06b6d4',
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
