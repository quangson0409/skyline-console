import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Dropdown, Space, Avatar, Segmented, Button, Tag, message } from 'antd';
import {
  MenuOutlined,
  DownOutlined,
  GlobalOutlined,
  CheckCircleFilled,
  DownloadOutlined,
  KeyOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  AppstoreOutlined,
  UserOutlined,
  SafetyOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '@/store/authStore';
import { useThemeStore, THEMES } from '@/store/themeStore';
import { isAdminPath } from '@/layouts/menuConfig';
import { useTranslation } from '@/core/i18n';
import SelectLang from '@/components/shell/SelectLang';
import useActionRunner from '@/components/Action/useActionRunner';
import { openRcAction, cloudsYamlAction, tokenAction } from './accountActions';
import ProjectSwitcher from './ProjectSwitcher';
import { isMac } from '@/components/shell/CommandPalette';

export default function GlobalHeader({ onToggleSidebar, onOpenSearch, isMobile = false }) {
  const navigate = useNavigate();
  const { handleAction, actionModal } = useActionRunner();
  const location = useLocation();
  const { t } = useTranslation();

  const { currentRegion, regions, switchRegion, hasAdminPageRole, user, logout } = useAuthStore();

  const { currentTheme, setTheme } = useThemeStore();
  const isDark = currentTheme === THEMES.DARK;
  const isAdmin = isAdminPath(location.pathname);

  // Regions list
  // regions come from skyline contrib/regions; until loaded, show only the current region
  const regionList = Array.isArray(regions) && regions.length ? regions : currentRegion ? [currentRegion] : [];
  const regionItems = regionList.map((r) => {
    const rName = typeof r === 'string' ? r : r.id || String(r);
    return {
      key: rName,
      label: (
        <Space size={8}>
          {rName === currentRegion && <CheckCircleFilled style={{ color: '#0068ff' }} />}
          <span>{rName}</span>
        </Space>
      ),
      onClick: async () => {
        if (rName === currentRegion) return;
        try {
          await switchRegion(rName);
          message.success(`${t('Region')}: ${rName}`);
          window.location.reload();
        } catch (err) {
          message.error(err?.response?.data?.detail || err.message);
        }
      },
    };
  });

  const userRoleTags = ((user && user.roles) || ['admin']).map((r, i) => {
    const roleName = typeof r === 'string' ? r : (r && r.name) || 'member';
    return (
      <Tag key={i} color="blue" variant="borderless" style={{ fontSize: 10, margin: '0 2px' }}>
        {roleName}
      </Tag>
    );
  });

  const userMenuItems = [
    {
      key: 'user-info',
      disabled: true,
      label: (
        <div style={{ padding: '6px 4px' }}>
          <div style={{ fontWeight: 700, color: 'var(--sk-text)', fontSize: 13 }}>
            {(user && user.username) || 'admin'}
          </div>
          <div
            style={{
              fontSize: 11,
              color: 'var(--sk-text-tertiary)',
              marginTop: 2,
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 2,
            }}
          >
            {t('Domain')}: <b>{(user && user.domain) || 'Default'}</b> | {t('Roles')}: {userRoleTags}
          </div>
        </div>
      ),
    },
    { type: 'divider' },
    {
      key: 'user-center',
      icon: <UserOutlined />,
      label: t('User Center'),
      onClick: () => navigate('/user/center'),
    },
    {
      key: 'credentials',
      icon: <KeyOutlined />,
      label: t('Application Credentials'),
      onClick: () => navigate('/user/application-credentials'),
    },
    {
      key: 'totp',
      icon: <SafetyOutlined />,
      label: t('Two-Factor Authentication'),
      onClick: () => navigate('/user/totp'),
    },
    { type: 'divider' },
    {
      key: 'change-pass',
      icon: <KeyOutlined />,
      label: t('Update Password'),
      onClick: () => navigate('/user/change-password'),
    },
    {
      key: 'token',
      icon: <SafetyOutlined />,
      label: t('Get Token'),
      onClick: () => handleAction(tokenAction()),
    },
    {
      key: 'openrc',
      icon: <DownloadOutlined />,
      label: t('Get OpenRC file'),
      onClick: () => handleAction(openRcAction()),
    },
    {
      key: 'clouds-yaml',
      icon: <DownloadOutlined />,
      label: t('Get clouds.yaml file'),
      onClick: () => handleAction(cloudsYamlAction()),
    },
    { type: 'divider' },
    {
      key: 'logout',
      danger: true,
      icon: <LogoutOutlined />,
      label: t('Log Out'),
      onClick: async () => {
        await logout();
        navigate('/auth/login', { replace: true });
      },
    },
  ];

  const themeOptions = [
    { label: t('Light'), value: THEMES.LIGHT },
    { label: t('Dark'), value: THEMES.DARK },
  ];

  return (
    <header
      style={{
        height: 54,
        padding: isMobile ? '0 12px' : '0 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: isDark ? '#0f172a' : '#ffffff',
        borderBottom: isDark ? '1px solid #1e293b' : '1px solid #f1f5f9',
        color: isDark ? '#ffffff' : '#0f172a',
        position: 'sticky',
        top: 0,
        zIndex: 100,
        boxShadow: isDark ? '0 1px 3px rgba(0,0,0,0.4)' : '0 1px 3px rgba(0,0,0,0.03)',
        boxSizing: 'border-box',
      }}
    >
      {/* Left: Hamburger, Brand, Project & Region Selectors */}
      <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 14 }}>
        {/* Hamburger Toggle */}
        <button
          onClick={onToggleSidebar}
          aria-label="Toggle navigation"
          style={{
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            width: 32,
            height: 32,
            borderRadius: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: isDark ? '#94a3b8' : '#475569',
            padding: 0,
            transition: 'background 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = isDark ? '#1e293b' : '#f1f5f9')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
        >
          <MenuOutlined style={{ fontSize: 16 }} />
        </button>

        {/* Brand Logo & Name */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            cursor: 'pointer',
            userSelect: 'none',
          }}
          onClick={() => navigate(isAdmin ? '/base/overview-admin' : '/base/overview')}
        >
          <div
            style={{
              width: 26,
              height: 26,
              borderRadius: 6,
              background: 'linear-gradient(135deg, #0068ff, #0052cc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 4px rgba(0, 104, 255, 0.25)',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path d="M12 3.5 L20.5 8 L12 12.5 L3.5 8 Z" fill="#ffffff" />
              <path
                d="M3.5 12.25 L12 16.75 L20.5 12.25"
                stroke="#ffffff"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M3.5 16.25 L12 20.75 L20.5 16.25"
                stroke="#ffffff"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.7"
              />
            </svg>
          </div>

          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: -0.2, whiteSpace: 'nowrap' }}>
            <span style={{ color: '#0068ff' }}>Skyline</span>
            {!isMobile && (
              <span style={{ color: isDark ? '#ffffff' : '#0f172a', fontWeight: 600, marginLeft: 4 }}>Console</span>
            )}
          </div>
        </div>

        {/* Project & Region Context Dropdowns (Desktop only) */}
        {!isMobile && (
          <>
            <div style={{ width: 1, height: 16, background: isDark ? '#334155' : '#e2e8f0', margin: '0 2px' }} />

            {/* Project switcher (legacy ProjectDropdown: hidden on administrator pages) */}
            {!isAdmin && <ProjectSwitcher />}

            {/* Region Dropdown */}
            <Dropdown menu={{ items: regionItems }} trigger={['click']}>
              <div
                style={{
                  cursor: 'pointer',
                  padding: '4px 8px',
                  borderRadius: 6,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 13,
                  color: isDark ? '#cbd5e1' : '#334155',
                  transition: 'background 0.15s ease',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = isDark ? '#1e293b' : '#f8fafc')}
                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
              >
                <GlobalOutlined style={{ color: '#0068ff', fontSize: 13 }} />
                <span style={{ fontWeight: 500 }}>{currentRegion || '-'}</span>
                <DownOutlined style={{ fontSize: 9, color: '#94a3b8' }} />
              </div>
            </Dropdown>
          </>
        )}
      </div>

      {/* Right Side: Search, Scope Toggle, SelectLang, Theme Switcher, Avatar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12 }}>
        {/* Command palette trigger (also Ctrl+K / Cmd+K) */}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label={t('Search')}
          aria-keyshortcuts={isMac() ? 'Meta+K' : 'Control+K'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            height: 30,
            padding: isMobile ? '0 8px' : '0 8px 0 10px',
            minWidth: isMobile ? 0 : 200,
            borderRadius: 6,
            border: isDark ? '1px solid #334155' : '1px solid #e2e8f0',
            background: isDark ? '#1e293b' : '#f8fafc',
            color: isDark ? '#94a3b8' : '#64748b',
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          <SearchOutlined />
          {!isMobile && (
            <>
              <span style={{ flex: 1, textAlign: 'left' }}>{t('Search')}…</span>
              <kbd
                style={{
                  fontFamily: 'inherit',
                  fontSize: 11,
                  padding: '1px 5px',
                  borderRadius: 4,
                  border: isDark ? '1px solid #475569' : '1px solid #cbd5e1',
                  background: isDark ? '#0f172a' : '#ffffff',
                }}
              >
                {isMac() ? '⌘K' : 'Ctrl K'}
              </kbd>
            </>
          )}
        </button>

        {/* Project / Administrator Scope Switcher (legacy: only users with system admin/reader role) */}
        {!hasAdminPageRole && !isAdmin ? null : isAdmin ? (
          <Button
            type="text"
            size="small"
            icon={<AppstoreOutlined style={{ color: '#0068ff' }} />}
            onClick={() => {
              navigate('/base/overview');
              message.info(t('Switched to Project view'));
            }}
            style={{
              height: 30,
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12,
              color: '#0068ff',
              padding: isMobile ? '0 6px' : '0 8px',
            }}
          >
            {isMobile ? '' : t('Project View')}
          </Button>
        ) : (
          <Button
            type="text"
            size="small"
            icon={<SafetyCertificateOutlined style={{ color: 'var(--sk-text-secondary)' }} />}
            onClick={() => {
              navigate('/base/overview-admin');
              message.info(t('Switched to Administrator view'));
            }}
            style={{
              height: 30,
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12,
              color: isDark ? '#cbd5e1' : '#475569',
              padding: isMobile ? '0 6px' : '0 8px',
            }}
          >
            {isMobile ? '' : t('Administrator')}
          </Button>
        )}

        {/* Language selector (i18n) */}
        <SelectLang compact={isMobile} />

        {/* Theme mode switcher (Desktop only) */}
        {!isMobile && (
          <Segmented
            size="small"
            value={currentTheme}
            onChange={(val) => setTheme(val)}
            options={themeOptions}
            style={{ fontSize: 12 }}
          />
        )}

        {/* User Avatar & Menu */}
        <Dropdown menu={{ items: userMenuItems }} trigger={['click']} placement="bottomRight">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
              padding: '2px',
              borderRadius: 20,
            }}
          >
            <Avatar
              size={28}
              style={{
                backgroundColor: '#0068ff',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {user && user.username ? user.username.substring(0, 2).toUpperCase() : 'AD'}
            </Avatar>
            <DownOutlined style={{ fontSize: 8, color: '#94a3b8' }} />
          </div>
        </Dropdown>
      </div>
      {actionModal}
    </header>
  );
}
