/**
 * Port Mirroring (Neutron Tap-as-a-Service) - /network/port-mirroring and /network/port-mirroring-admin.
 * One antd Tabs page, each tab an embedded ResourcePage; active tab synced with ?tab=.
 * The route is gated on the `taas` extension (MENU_ENDPOINTS); the Tap Mirrors tab needs `tap-mirror`.
 * With the OVN driver of TaaS (known from the agent list, admin only) tap services and tap flows cannot be
 * created: the page says so, opens on Tap Mirrors and hides those two create buttons.
 */
import React, { useEffect, useState } from 'react';
import { Alert, Breadcrumb, Card, Tabs } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { useServiceCheck } from '@/api/core/serviceCheck';
import { useTranslation } from '@/core/i18n';
import { OVN_TAAS_HINT, TAP_MIRROR_EXT } from './helpers';
import { fetchTaasBackend } from './data';
import { TapFlowsTab, TapMirrorsTab, TapServicesTab } from './tabs';

const tabDefs = (t, hasTapMirror) =>
  [
    { key: 'tap_services', label: t('Tap Services'), Component: TapServicesTab },
    { key: 'tap_flows', label: t('Tap Flows'), Component: TapFlowsTab },
    hasTapMirror && { key: 'tap_mirrors', label: t('Tap Mirrors'), Component: TapMirrorsTab },
  ].filter(Boolean);

export default function PortMirroringPage() {
  const { t } = useTranslation();
  const isAvailable = useServiceCheck();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = tabDefs(t, isAvailable(TAP_MIRROR_EXT));
  const [backend, setBackend] = useState(null);
  useEffect(() => {
    let live = true;
    fetchTaasBackend().then((value) => live && setBackend(value));
    return () => {
      live = false;
    };
  }, []);
  const ovn = backend === 'ovn';
  const requested = searchParams.get('tab');
  const fallback = ovn && tabs.some((tab) => tab.key === 'tap_mirrors') ? 'tap_mirrors' : tabs[0].key;
  const activeKey = tabs.some((tab) => tab.key === requested) ? requested : fallback;

  return (
    <div style={{ maxWidth: 1600, margin: '0 auto' }}>
      <Breadcrumb
        items={[{ title: t('Network') }, { title: t('Port Mirroring') }]}
        style={{ marginBottom: 16, fontSize: 13 }}
      />
      <div style={{ marginBottom: 20 }}>
        <h1 className="page-title" style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>
          {t('Port Mirroring')}
        </h1>
        <div style={{ marginTop: 4, color: 'var(--sk-text-tertiary)' }}>
          {t('Copy the traffic of a port to a monitoring instance (tap service) or to a remote GRE / ERSPAN endpoint.')}
        </div>
      </div>
      {ovn && <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t(OVN_TAAS_HINT)} />}
      <Card variant="borderless" style={{ borderRadius: 8 }}>
        <Tabs
          activeKey={activeKey}
          onChange={(key) => {
            const next = new URLSearchParams(searchParams);
            next.set('tab', key);
            setSearchParams(next, { replace: true });
          }}
          items={tabs.map(({ key, label, Component }) => ({
            key,
            label,
            children: key === activeKey ? <Component noCreate={ovn} /> : null,
          }))}
        />
      </Card>
    </div>
  );
}
