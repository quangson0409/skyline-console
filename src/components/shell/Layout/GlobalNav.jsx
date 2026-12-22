import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Drawer, Empty, Input, theme } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from '@/core/i18n';
import { filterMenuBySearch, findMenuSelection, firstMenuPath } from '@/layouts/menuConfig';
import { useNavMenu } from './useNavMenu';
import './GlobalNav.css';

export const HEADER_HEIGHT = 54;

/**
 * Service list opened from the header menu button (legacy components/Layout/GlobalNav): the services on the
 * left open their first page, and every page of every service is listed on the right with a search box.
 */
export default function GlobalNav({ open, onClose }) {
  const { t } = useTranslation();
  const { token } = theme.useToken();
  const location = useLocation();
  const { menu } = useNavMenu();
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);

  const { selectedKey, openKey } = useMemo(() => findMenuSelection(menu, location.pathname), [menu, location.pathname]);
  const groups = useMemo(() => filterMenuBySearch(menu, search), [menu, search]);

  // A link closes the panel; this also covers browser back/forward while it is open
  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return undefined;
    setSearch('');
    const timer = setTimeout(() => searchRef.current?.focus(), 150);
    return () => clearTimeout(timer);
  }, [open]);

  const isCurrentGroup = (item) => (item.children ? item.key === openKey : (item.path || item.key) === selectedKey);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="left"
      closable={false}
      width="min(1080px, 100vw)"
      rootClassName="sk-gnav-root"
      rootStyle={{ top: HEADER_HEIGHT }}
      styles={{ body: { padding: 0 }, mask: { background: 'rgba(15, 23, 42, 0.25)' } }}
      destroyOnHidden
    >
      <nav className="sk-gnav" aria-label={t('Service List')} style={{ '--gn-primary': token.colorPrimary }}>
        <div className="sk-gnav-services">
          <div className="sk-gnav-heading">{t('Service List')}</div>
          {menu.map((item) => (
            <Link
              key={item.key}
              to={firstMenuPath(item)}
              className={`sk-gnav-service${isCurrentGroup(item) ? ' is-current' : ''}`}
            >
              <span className="sk-gnav-service-icon">{item.icon}</span>
              <span className="sk-gnav-service-label">{item.label}</span>
            </Link>
          ))}
        </div>
        <div className="sk-gnav-pages">
          <Input
            ref={searchRef}
            className="sk-gnav-search"
            prefix={<SearchOutlined />}
            placeholder={t('Search')}
            allowClear
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {groups.length ? (
            <div className="sk-gnav-columns">
              {groups.map((item) => (
                <section key={item.key} className="sk-gnav-group">
                  <div className={`sk-gnav-group-title${isCurrentGroup(item) ? ' is-current' : ''}`}>
                    <span className="sk-gnav-service-icon">{item.icon}</span>
                    {item.label}
                  </div>
                  {(item.children || [item]).map((page) => {
                    const path = page.path || page.key;
                    return (
                      <Link key={path} to={path} className={`sk-gnav-page${path === selectedKey ? ' is-current' : ''}`}>
                        {page.label}
                        {page.badge && <span className="sk-sidenav-badge">{page.badge}</span>}
                      </Link>
                    );
                  })}
                </section>
              ))}
            </div>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No matching services')} />
          )}
        </div>
      </nav>
    </Drawer>
  );
}
