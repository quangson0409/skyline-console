import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input, Modal, Spin, Tag, theme } from 'antd';
import {
  ClockCircleOutlined,
  CloudServerOutlined,
  FileOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import { THEMES, useThemeStore } from '@/store/themeStore';
import { useServiceCheck } from '@/api/core/serviceCheck';
import { filterMenuByEndpoints, getAdminMenu, getTenantMenu, isAdminPath } from '@/layouts/menuConfig';
import { useTranslation } from '@/core/i18n';
import { flattenMenu, pushRecent, readRecent, searchItems, writeRecent } from './commandSearch';
import { searchResources } from './resourceSearch';

const RESOURCE_DEBOUNCE_MS = 300;
const identity = (s) => s;

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

/** Opens the palette on Ctrl+K / Cmd+K anywhere in the console */
export const useCommandPaletteShortcut = (open) => {
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
};

const usePageIndex = (t, hasAdminPageRole, hasEndpoint) =>
  useMemo(() => {
    const pages = flattenMenu(
      filterMenuByEndpoints(getTenantMenu(t), hasEndpoint),
      filterMenuByEndpoints(getTenantMenu(identity), hasEndpoint),
      'project'
    );
    if (!hasAdminPageRole) return pages;
    return pages.concat(
      flattenMenu(
        filterMenuByEndpoints(getAdminMenu(t), hasEndpoint),
        filterMenuByEndpoints(getAdminMenu(identity), hasEndpoint),
        'admin'
      )
    );
  }, [t, hasAdminPageRole, hasEndpoint]);

export default function CommandPalette({ open, onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = theme.useToken();
  const hasAdminPageRole = useAuthStore((s) => s.hasAdminPageRole);
  const { currentTheme, toggleTheme } = useThemeStore();
  // the admin view (every project) only for a user who may open admin pages, whatever the URL says
  const adminScope = hasAdminPageRole && isAdminPath(location.pathname);
  const projectId = useAuthStore((s) => s.currentProject?.id || '');

  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const [resources, setResources] = useState({ query: '', items: [], loading: false });
  const listRef = useRef(null);
  const inputRef = useRef(null);

  const hasEndpoint = useServiceCheck();
  const pages = usePageIndex(t, hasAdminPageRole, hasEndpoint);
  const pageByPath = useMemo(() => new Map(pages.map((p) => [p.path, p])), [pages]);

  // remember menu pages the user lands on, however they got there
  useEffect(() => {
    if (!pageByPath.has(location.pathname)) return;
    setRecent((list) => {
      const next = pushRecent(list, location.pathname);
      writeRecent(next);
      return next;
    });
  }, [location.pathname, pageByPath]);

  const actions = useMemo(() => {
    const list = [
      {
        id: 'act:theme',
        type: 'action',
        title: currentTheme === THEMES.DARK ? t('Switch to light theme') : t('Switch to dark theme'),
        keywords: 'theme dark light mode',
        run: toggleTheme,
      },
      {
        id: 'act:create-instance',
        type: 'action',
        title: t('Create Instance'),
        keywords: 'new server vm launch',
        path: '/compute/instance/create',
      },
    ];
    if (hasEndpoint('cinder')) {
      list.push({
        id: 'act:create-volume',
        type: 'action',
        title: t('Create Volume'),
        keywords: 'new disk',
        path: '/storage/volume/create',
      });
    }
    if (hasAdminPageRole) {
      list.push(
        adminScope
          ? { id: 'act:scope', type: 'action', title: t('Project View'), keywords: 'scope', path: '/base/overview' }
          : {
              id: 'act:scope',
              type: 'action',
              title: t('Administrator'),
              keywords: 'admin scope',
              path: '/base/overview-admin',
            }
      );
    }
    return list;
  }, [t, currentTheme, toggleTheme, hasAdminPageRole, adminScope, hasEndpoint]);

  const trimmed = query.trim();

  useEffect(() => {
    if (!open || trimmed.length < 2) {
      setResources({ query: trimmed, items: [], loading: false });
      return undefined;
    }
    let alive = true;
    setResources((r) => ({ ...r, loading: true }));
    const timer = setTimeout(async () => {
      const items = await searchResources(trimmed, { admin: adminScope, projectId });
      if (alive) setResources({ query: trimmed, items, loading: false });
    }, RESOURCE_DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, trimmed, adminScope, projectId]);

  const sections = useMemo(() => {
    if (!trimmed) {
      const recentPages = recent
        .filter((p) => p !== location.pathname)
        .map((p) => pageByPath.get(p))
        .filter(Boolean);
      return [
        { key: 'recent', title: t('Recent'), items: recentPages },
        { key: 'actions', title: t('Actions'), items: actions },
      ].filter((s) => s.items.length);
    }
    return [
      { key: 'pages', title: t('Pages'), items: searchItems(pages, trimmed, 8) },
      { key: 'actions', title: t('Actions'), items: searchItems(actions, trimmed, 4) },
      {
        key: 'resources',
        title: t('Resources'),
        items: resources.query === trimmed ? resources.items : [],
        loading: resources.loading,
      },
    ].filter((s) => s.items.length || s.loading);
  }, [trimmed, recent, location.pathname, pageByPath, actions, pages, resources, t]);

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);

  useEffect(() => setActive(0), [trimmed]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return undefined;
    }
    // focus as soon as the dialog content mounts (it does not wait for the open animation),
    // so the first keystrokes after Ctrl+K are not lost
    let frame;
    let tries = 0;
    const focusInput = () => {
      const el = inputRef.current?.input;
      if (el) el.focus();
      if ((!el || document.activeElement !== el) && tries++ < 20) frame = requestAnimationFrame(focusInput);
    };
    frame = requestAnimationFrame(focusInput);
    // keys typed before the input exists go into the query instead of the page
    const buffer = (e) => {
      if (document.activeElement === inputRef.current?.input) return;
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      setQuery((q) => q + e.key);
    };
    window.addEventListener('keydown', buffer, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', buffer, true);
    };
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const execute = (item) => {
    if (!item) return;
    onClose();
    if (item.run) item.run();
    if (item.path) navigate(item.path);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (flat.length ? (i + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(flat[active]);
    }
  };

  const iconOf = (item, sectionKey) => {
    if (sectionKey === 'recent') return <ClockCircleOutlined />;
    if (item.type === 'action') return <ThunderboltOutlined />;
    if (item.type === 'resource') return <CloudServerOutlined />;
    return <FileOutlined />;
  };

  const muted = { color: token.colorTextTertiary, fontSize: 12 };
  let index = -1;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={640}
      style={{ top: 96 }}
      styles={{ content: { padding: 0, overflow: 'hidden' } }}
      destroyOnHidden
      afterOpenChange={(visible) => visible && inputRef.current?.focus()}
      aria-label={t('Search')}
    >
      <Input
        autoFocus
        ref={inputRef}
        size="large"
        variant="borderless"
        prefix={<SearchOutlined style={{ color: token.colorTextTertiary }} />}
        placeholder={t('Search pages, actions, instance name or IP, resource ID…')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded
        aria-controls="command-palette-list"
        aria-activedescendant={flat[active] ? `cmd-${active}` : undefined}
        style={{ padding: '14px 16px', borderBottom: `1px solid ${token.colorBorderSecondary}`, borderRadius: 0 }}
      />
      <div
        ref={listRef}
        id="command-palette-list"
        role="listbox"
        style={{ maxHeight: 420, overflowY: 'auto', padding: '6px 8px' }}
      >
        {sections.map((section) => (
          <div key={section.key} role="group" aria-label={section.title} style={{ marginBottom: 4 }}>
            <div style={{ ...muted, fontWeight: 600, padding: '8px 8px 4px' }}>
              {section.title}
              {section.loading && <Spin size="small" style={{ marginLeft: 8 }} />}
            </div>
            {section.items.map((item) => {
              index += 1;
              const i = index;
              const isActive = i === active;
              return (
                <div
                  key={item.id}
                  id={`cmd-${i}`}
                  role="option"
                  aria-selected={isActive}
                  data-active={isActive}
                  onMouseMove={() => !isActive && setActive(i)}
                  onClick={() => execute(item)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: token.borderRadius,
                    cursor: 'pointer',
                    background: isActive ? token.colorPrimaryBg : 'transparent',
                  }}
                >
                  <span style={{ color: isActive ? token.colorPrimary : token.colorTextTertiary, fontSize: 14 }}>
                    {iconOf(item, section.key)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ color: token.colorText, whiteSpace: 'nowrap' }}>{item.title}</span>
                    {(item.group || item.subtitle) && (
                      <span style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.type === 'resource' ? item.subtitle : item.group}
                      </span>
                    )}
                  </span>
                  {item.type === 'resource' && <Tag style={{ marginInlineEnd: 0 }}>{t(item.kind)}</Tag>}
                  {item.scope === 'admin' && (
                    <Tag color="red" style={{ marginInlineEnd: 0 }}>
                      {t('Admin')}
                    </Tag>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        {!sections.length && trimmed && (
          <div style={{ ...muted, fontSize: 13, padding: '24px 8px', textAlign: 'center' }}>
            {t('No results for "{query}"', { query: trimmed })}
          </div>
        )}
      </div>
      <div
        style={{
          ...muted,
          display: 'flex',
          gap: 16,
          padding: '8px 16px',
          borderTop: `1px solid ${token.colorBorderSecondary}`,
          background: token.colorFillQuaternary,
        }}
      >
        <span>↑↓ {t('to navigate')}</span>
        <span>Enter {t('to open')}</span>
        <span>Esc {t('to close')}</span>
      </div>
    </Modal>
  );
}
