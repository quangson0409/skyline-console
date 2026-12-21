import React, { useLayoutEffect, useMemo } from 'react';
import { ConfigProvider } from 'antd';
import { useThemeStore } from '@/store/themeStore';

/**
 * antd theme for the whole app (auth pages included). Static calls such as message.error()
 * or Modal.confirm() render outside the React tree, so they get the theme through holderRender.
 */
export default function ThemeProvider({ children }) {
  const currentTheme = useThemeStore((s) => s.currentTheme);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the config is derived from currentTheme only
  const themeConfig = useMemo(() => useThemeStore.getState().getAntdThemeConfig(), [currentTheme]);

  useLayoutEffect(() => {
    ConfigProvider.config({
      holderRender: (holder) => <ConfigProvider theme={themeConfig}>{holder}</ConfigProvider>,
    });
  }, [themeConfig]);

  return <ConfigProvider theme={themeConfig}>{children}</ConfigProvider>;
}
