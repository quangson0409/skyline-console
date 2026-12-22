import React, { useState, useEffect, useCallback } from 'react';
import { Layout, ConfigProvider, Drawer } from 'antd';
import { Outlet, useNavigate, useLocation, Navigate } from 'react-router-dom';
import GlobalHeader from '@/components/shell/Layout/GlobalHeader';
import SidebarNav from '@/components/shell/Layout/SidebarNav';
import GlobalNav from '@/components/shell/Layout/GlobalNav';
import CommandPalette, { useCommandPaletteShortcut } from '@/components/shell/CommandPalette';
import { useThemeStore, THEMES } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { handleSessionExpired, isTokenExpired } from '@/api/core/client';
import { useTranslation } from '@/core/i18n';
import { isAdminPath, getRequiredEndpoint } from '@/layouts/menuConfig';
import { useServiceCheck, serviceLabel } from '@/api/core/serviceCheck';
import { Result, Button, Spin } from 'antd';
import viVN from 'antd/locale/vi_VN';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';

const { Content } = Layout;

const MENU_COLLAPSED_KEY = 'skyline_menu_collapsed';

const antdLocales = {
  vi: viVN,
  en: enUS,
  zh: zhCN,
};

export default function MainLayout() {
  // Legacy Menu kept the folded state in localStorage (menuCollapsed)
  const [collapsed, setCollapsedState] = useState(() => {
    try {
      return localStorage.getItem(MENU_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const setCollapsed = useCallback((value) => {
    setCollapsedState(value);
    try {
      localStorage.setItem(MENU_COLLAPSED_KEY, String(value));
    } catch {
      // storage unavailable: the state still applies for this session
    }
  }, []);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  // Header menu button opens the service list (legacy GlobalNav); the sidebar folds with its own tab
  const [globalNavOpen, setGlobalNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  useCommandPaletteShortcut(openPalette);

  const { isAuthenticated, token, checkTokenExpiry, hasAdminPageRole, fetchProfile, applyProfile } = useAuthStore();
  // SSO return (legacy rootStore.getUserProfileAndPolicy on load): the IdP round-trip leaves only the
  // skyline session cookie, so try the profile once before sending the user to the login page.
  const [probingSession, setProbingSession] = useState(!token);
  useEffect(() => {
    if (token) return undefined;
    let alive = true;
    fetch('/api/openstack/skyline/api/v1/profile', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then(async (profile) => {
        if (alive && profile?.keystone_token) await applyProfile(profile);
      })
      .catch(() => {})
      .finally(() => alive && setProbingSession(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const navigate = useNavigate();
  const location = useLocation();

  const { getAntdThemeConfig, currentTheme } = useThemeStore();
  const { locale, t } = useTranslation();
  const hasEndpoint = useServiceCheck();

  const themeConfig = getAntdThemeConfig();
  const antdLocale = antdLocales[locale] || enUS;

  const isDark = currentTheme === THEMES.DARK;
  const contentBg = isDark ? '#090d16' : '#f8fafc';

  // Refresh profile + system roles once per app load (roles may change in keystone)
  useEffect(() => {
    if (isAuthenticated && token) fetchProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Session expiry heartbeat monitor
  useEffect(() => {
    const monitorSession = () => {
      if (isTokenExpired() || checkTokenExpiry()) {
        handleSessionExpired();
      }
    };

    // Run check every 20 seconds
    const interval = setInterval(monitorSession, 20000);
    return () => clearInterval(interval);
  }, [location, checkTokenExpiry]);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (!mobile) {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (probingSession && !token) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }

  // Proactive Route Guard: if unauthenticated or expired, redirect to login
  if (!isAuthenticated || !token || isTokenExpired()) {
    const currentPath = location.pathname + location.search;
    return <Navigate to={`/auth/login?redirect=${encodeURIComponent(currentPath)}&expired=1`} replace />;
  }

  // Legacy layouts/Base init(): administrator pages require a system admin/reader role
  if (isAdminPath(location.pathname) && !hasAdminPageRole) {
    return <Navigate to="/base/overview" replace />;
  }

  const handleToggle = () => {
    if (isMobile) {
      setMobileDrawerOpen(!mobileDrawerOpen);
    } else {
      setGlobalNavOpen(!globalNavOpen);
    }
  };

  return (
    <ConfigProvider theme={themeConfig} locale={antdLocale}>
      <Layout style={{ minHeight: '100vh', background: contentBg }}>
        <GlobalHeader onToggleSidebar={handleToggle} onOpenSearch={openPalette} isMobile={isMobile} />
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        {!isMobile && <GlobalNav open={globalNavOpen} onClose={() => setGlobalNavOpen(false)} />}
        <Layout hasSider={!isMobile} style={{ background: contentBg }}>
          {isMobile ? (
            <Drawer
              open={mobileDrawerOpen}
              onClose={() => setMobileDrawerOpen(false)}
              placement="left"
              styles={{ body: { padding: 0 } }}
              width={260}
              destroyOnHidden
            >
              <SidebarNav inDrawer onSelect={() => setMobileDrawerOpen(false)} />
            </Drawer>
          ) : (
            <SidebarNav collapsed={collapsed} onCollapseChange={setCollapsed} />
          )}
          <Layout style={{ padding: isMobile ? '12px 12px' : '24px 28px', background: contentBg, minWidth: 0 }}>
            <Content style={{ minHeight: 280 }}>
              {(() => {
                const endpoint = getRequiredEndpoint(location.pathname);
                if (endpoint && !hasEndpoint(endpoint)) {
                  return (
                    <Result
                      status="info"
                      title={t('Service unavailable')}
                      subTitle={t('The {service} service is not deployed in the current region.', {
                        service: serviceLabel(endpoint),
                      })}
                      extra={<Button onClick={() => navigate('/base/overview')}>{t('Back to Home')}</Button>}
                    />
                  );
                }
                // key by locale: pages using the plain t() re-render in the new language
                return <Outlet key={locale} />;
              })()}
            </Content>
          </Layout>
        </Layout>
      </Layout>
    </ConfigProvider>
  );
}
