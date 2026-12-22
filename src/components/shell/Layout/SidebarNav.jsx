import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ConfigProvider, Menu, Tag, Typography, theme } from 'antd';
import { useNavigate, useLocation } from 'react-router-dom';
import { useThemeStore, THEMES } from '@/store/themeStore';
import { findMenuSelection } from '@/layouts/menuConfig';
import { useNavMenu } from './useNavMenu';
import { SafetyCertificateOutlined, AppstoreOutlined, MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons';
import { useTranslation } from '@/core/i18n';
import './SidebarNav.css';

const { Text } = Typography;

export const SIDER_WIDTH = 240;
export const SIDER_COLLAPSED_WIDTH = 56;
const HOVER_OPEN_DELAY = 150;

const leafLabel = (item) => (
  <span className="sk-sidenav-leaf" title={item.label}>
    <span className="sk-sidenav-dot" aria-hidden="true" />
    <span className="sk-sidenav-leaf-text">{item.label}</span>
    {item.badge && <span className="sk-sidenav-badge">{item.badge}</span>}
  </span>
);

/**
 * Left navigation, after the legacy layouts/Base/Menu.jsx: only one group is open at a time and it follows
 * the current route, a detail page highlights its list entry, and the collapsed sider shows the top-level
 * icons and opens over the page while hovered. `inDrawer` renders it full width for the mobile drawer.
 */
export default function SidebarNav({ collapsed = false, onCollapseChange, onSelect, inDrawer = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentTheme } = useThemeStore();
  const { token } = theme.useToken();
  const { t } = useTranslation();

  const isDark = currentTheme === THEMES.DARK;
  const { menu: rawMenu, isAdmin } = useNavMenu();

  const { selectedKey, openKey } = useMemo(
    () => findMenuSelection(rawMenu, location.pathname),
    [rawMenu, location.pathname]
  );

  // Accordion: the group of the current route opens on every navigation, the others close
  const [openKeys, setOpenKeys] = useState(openKey ? [openKey] : []);
  useEffect(() => {
    setOpenKeys(openKey ? [openKey] : []);
  }, [openKey]);

  const onOpenChange = (keys) => {
    const latest = keys.find((key) => !openKeys.includes(key));
    setOpenKeys(latest ? [latest] : []);
  };

  // Collapsed sider expands over the page while the pointer is on it (legacy hover state)
  const [hover, setHover] = useState(false);
  const hoverTimer = useRef(null);
  const isCollapsed = !inDrawer && collapsed;
  const iconOnly = isCollapsed && !hover;

  useEffect(() => {
    if (!collapsed) setHover(false);
  }, [collapsed]);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const onMouseEnter = () => {
    if (!isCollapsed) return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover(true), HOVER_OPEN_DELAY);
  };
  const onMouseLeave = () => {
    clearTimeout(hoverTimer.current);
    setHover(false);
  };

  const menuItems = useMemo(() => {
    if (iconOnly) {
      return rawMenu.map((item) => ({
        key: item.children ? item.key : item.path || item.key,
        icon: item.icon,
        label: item.label,
        title: item.label,
      }));
    }
    return rawMenu.map((item) => {
      if (item.children) {
        return {
          key: item.key,
          icon: item.icon,
          label: <span title={item.label}>{item.label}</span>,
          children: item.children.map((child) => ({
            key: child.path || child.key,
            icon: child.icon,
            label: leafLabel(child),
          })),
        };
      }
      return {
        key: item.path || item.key,
        icon: item.icon,
        label: <span title={item.label}>{item.label}</span>,
      };
    });
  }, [rawMenu, iconOnly]);

  // Icon-only mode highlights the top-level entry that holds the page (legacy getFirstLevelKeys)
  const menuSelectedKeys = iconOnly ? [openKey || selectedKey].filter(Boolean) : [selectedKey].filter(Boolean);

  const onClick = ({ key }) => {
    if (key.startsWith('/')) {
      if (key !== location.pathname) navigate(key);
      if (typeof onSelect === 'function') onSelect();
      return;
    }
    // A group icon in icon-only mode (touch screens have no hover): expand and open that group
    if (iconOnly) {
      clearTimeout(hoverTimer.current);
      setHover(true);
      setOpenKeys([key]);
    }
  };

  const toggle = () => {
    clearTimeout(hoverTimer.current);
    setHover(false);
    if (typeof onCollapseChange === 'function') onCollapseChange(!collapsed);
  };

  const primary = token.colorPrimary;
  const menuTheme = {
    components: {
      Menu: {
        itemBg: 'transparent',
        subMenuItemBg: 'transparent',
        itemColor: isDark ? '#cbd5e1' : '#334155',
        itemHoverColor: isDark ? '#f1f5f9' : '#0f172a',
        itemHoverBg: isDark ? '#161e2e' : '#f1f5f9',
        itemActiveBg: isDark ? '#1a2332' : '#e8f0fe',
        itemSelectedBg: primary,
        itemSelectedColor: '#ffffff',
        groupTitleColor: isDark ? '#94a3b8' : '#64748b',
        itemBorderRadius: 6,
        subMenuItemBorderRadius: 6,
        itemMarginInline: 8,
        itemMarginBlock: 3,
        itemHeight: 38,
        iconSize: 16,
        collapsedIconSize: 17,
        collapsedWidth: SIDER_COLLAPSED_WIDTH,
        iconMarginInlineEnd: 12,
        activeBarBorderWidth: 0,
        fontSize: 13,
      },
    },
  };

  const width = inDrawer ? '100%' : iconOnly ? SIDER_COLLAPSED_WIDTH : SIDER_WIDTH;
  const slotWidth = inDrawer ? '100%' : collapsed ? SIDER_COLLAPSED_WIDTH : SIDER_WIDTH;

  return (
    <div className={`sk-sidenav-slot${inDrawer ? ' is-drawer' : ''}`} style={{ width: slotWidth }}>
      <aside
        className={`sk-sidenav${isCollapsed && hover ? ' is-floating' : ''}`}
        style={{ width, '--sn-primary': primary }}
        aria-label={t('Navigation')}
      >
        <div className="sk-sidenav-body" onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
          {!iconOnly && (
            <div className="sk-sidenav-scope">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                {isAdmin ? (
                  <SafetyCertificateOutlined style={{ color: '#ef4444', fontSize: 13 }} />
                ) : (
                  <AppstoreOutlined style={{ color: primary, fontSize: 13 }} />
                )}
                <Text
                  ellipsis={{ tooltip: true }}
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    color: isAdmin ? '#ef4444' : isDark ? '#94a3b8' : '#64748b',
                  }}
                >
                  {isAdmin ? `${t('Administrator')} View` : `${t('Project')} View`}
                </Text>
              </div>
              <Tag
                color={isAdmin ? 'error' : 'processing'}
                variant="borderless"
                style={{
                  flexShrink: 0,
                  fontSize: 10,
                  lineHeight: '16px',
                  padding: '0 6px',
                  margin: '0 0 0 8px',
                  borderRadius: 10,
                }}
              >
                {isAdmin ? t('System Admin') : t('Project')}
              </Tag>
            </div>
          )}

          <div className="sk-sidenav-scroll">
            <ConfigProvider theme={menuTheme}>
              <Menu
                mode="inline"
                theme="light"
                inlineCollapsed={iconOnly}
                inlineIndent={16}
                selectedKeys={menuSelectedKeys}
                openKeys={iconOnly ? [] : openKeys}
                onOpenChange={onOpenChange}
                items={menuItems}
                onClick={onClick}
              />
            </ConfigProvider>
          </div>
        </div>

        {!inDrawer && (
          <button
            type="button"
            className="sk-sidenav-trigger"
            onClick={toggle}
            aria-label={collapsed ? t('Expand menu') : t('Collapse menu')}
            title={collapsed ? t('Expand menu') : t('Collapse menu')}
          >
            {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          </button>
        )}
      </aside>
    </div>
  );
}
