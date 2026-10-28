/**
 * Ports Tab for Network Topology (matching Rassvet [Ports] view)
 * Provides comprehensive tabular listing of all ports in the current project,
 * with search, device owner classification, fixed IP pills, Floating IP tags, and scale-friendly filters.
 */
import React, { useMemo, useState } from 'react';
import { Input, Table, Tag, Tooltip, message } from 'antd';
import {
  CopyOutlined,
  FilterOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import Status from '@/components/Status';
import { t } from '@/core/i18n';

export default function TopologyPortsTable({
  ports = [],
  networks = [],
  subnets = [],
  servers = [],
  routers = [],
  floatingIps = [],
  loadbalancers = [],
  hideShutoff = false,
  onlyFip = false,
  showLbs = true,
  focusRouterId = 'ALL',
  isDark = false,
  onSelectPort,
}) {
  const [search, setSearch] = useState('');

  const networkMap = useMemo(
    () => Object.fromEntries((networks || []).map((n) => [n.id, n.name || n.id])),
    [networks]
  );
  const subnetMap = useMemo(
    () =>
      Object.fromEntries(
        (subnets || []).map((s) => [s.id, s.cidr ? `${s.name || s.id.slice(0, 8)} (${s.cidr})` : s.name || s.id])
      ),
    [subnets]
  );
  const serverMap = useMemo(
    () => Object.fromEntries((servers || []).map((s) => [s.id, s.name || s.id])),
    [servers]
  );
  const serverObjMap = useMemo(
    () => Object.fromEntries((servers || []).map((s) => [s.id, s])),
    [servers]
  );
  const routerMap = useMemo(
    () => Object.fromEntries((routers || []).map((r) => [r.id, r.name || r.id])),
    [routers]
  );

  const fipByPortId = useMemo(() => {
    const map = {};
    (floatingIps || []).forEach((f) => {
      if (f.port_id) map[f.port_id] = f.floating_ip_address;
    });
    return map;
  }, [floatingIps]);

  const lbPortSet = useMemo(() => {
    const set = new Set();
    (loadbalancers || []).forEach((lb) => {
      if (lb.vip_port_id) set.add(lb.vip_port_id);
      if (lb.id) set.add(lb.id);
    });
    return set;
  }, [loadbalancers]);

  // Subnets connected to focused router
  const routerConnectedSubnetSet = useMemo(() => {
    if (!focusRouterId || focusRouterId === 'ALL') return null;
    const targetRouter = (routers || []).find((r) => r.id === focusRouterId);
    if (!targetRouter) return new Set();
    const subSet = new Set(targetRouter.subnets || targetRouter.connectedSubnetIds || []);
    // Also include router interfaces found directly in ports
    ports.forEach((p) => {
      if (p.device_id === focusRouterId && p.fixed_ips?.length) {
        p.fixed_ips.forEach((f) => subSet.add(f.subnet_id));
      }
    });
    return subSet;
  }, [focusRouterId, routers, ports]);

  const copyText = (txt) => {
    navigator.clipboard?.writeText?.(txt);
    message.success(t('Copied to clipboard'));
  };

  const filtered = useMemo(() => {
    let list = ports || [];

    // 1. Scale-Friendly Filter: Hide Shutoff instances
    if (hideShutoff) {
      list = list.filter((p) => {
        const s = serverObjMap[p.device_id];
        if (s) {
          const st = String(s.status || s.vm_state || '').toUpperCase();
          if (
            st === 'SHUTOFF' ||
            st === 'STOPPED' ||
            st === 'SHELVED' ||
            st === 'SHELVED_OFFLOADED'
          ) {
            return false;
          }
        }
        return true;
      });
    }

    // 2. Scale-Friendly Filter: Only with Public Floating IP
    if (onlyFip) {
      list = list.filter((p) => {
        if (fipByPortId[p.id]) return true;
        const s = serverObjMap[p.device_id];
        if (s && s.floating_addresses && s.floating_addresses.length > 0) return true;
        return false;
      });
    }

    // 3. Scale-Friendly Filter: Toggle Load Balancers
    if (!showLbs) {
      list = list.filter((p) => {
        if (lbPortSet.has(p.id) || lbPortSet.has(p.device_id)) return false;
        const owner = String(p.device_owner || '').toLowerCase();
        if (owner.includes('loadbalancer') || owner.includes('octavia')) return false;
        return true;
      });
    }

    // 4. Focus Router Filter
    if (focusRouterId && focusRouterId !== 'ALL' && routerConnectedSubnetSet) {
      list = list.filter((p) => {
        if (p.device_id === focusRouterId) return true;
        if (p.fixed_ips?.some((f) => routerConnectedSubnetSet.has(f.subnet_id))) return true;
        return false;
      });
    }

    // 5. Query Search Filter
    const q = search.trim().toLowerCase();
    if (!q) return list;

    return list.filter((p) => {
      const name = String(p.name || '').toLowerCase();
      const id = String(p.id || '').toLowerCase();
      const mac = String(p.mac_address || '').toLowerCase();
      const devOwner = String(p.device_owner || '').toLowerCase();
      const ips = (p.fixed_ips || []).map((f) => String(f.ip_address || '').toLowerCase()).join(' ');
      const devName = String(
        serverMap[p.device_id] || routerMap[p.device_id] || p.device_id || ''
      ).toLowerCase();
      const fip = String(fipByPortId[p.id] || '').toLowerCase();
      return (
        name.includes(q) ||
        id.includes(q) ||
        mac.includes(q) ||
        devOwner.includes(q) ||
        ips.includes(q) ||
        devName.includes(q) ||
        fip.includes(q)
      );
    });
  }, [
    ports,
    hideShutoff,
    onlyFip,
    showLbs,
    focusRouterId,
    routerConnectedSubnetSet,
    search,
    serverObjMap,
    serverMap,
    routerMap,
    fipByPortId,
    lbPortSet,
  ]);

  const columns = [
    {
      title: t('Port / ID'),
      key: 'name',
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 600, color: isDark ? '#F8FAFC' : '#0F172A' }}>
            {r.name || <span style={{ color: '#94A3B8' }}>{t('(No name)')}</span>}
          </div>
          <div
            className="font-mono"
            style={{ fontSize: 11, color: '#64748B', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <span>{r.id.slice(0, 13)}...</span>
            <Tooltip title={t('Copy ID')}>
              <CopyOutlined
                onClick={() => copyText(r.id)}
                style={{ cursor: 'pointer', color: '#0068FF' }}
              />
            </Tooltip>
          </div>
        </div>
      ),
    },
    {
      title: t('Status'),
      dataIndex: 'status',
      width: 110,
      render: (st) => <Status status={st || 'DOWN'} />,
    },
    {
      title: t('Fixed & Floating IP / Subnet'),
      key: 'fixed_ips',
      render: (_, r) => {
        const publicFip = fipByPortId[r.id];
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {/* Fixed IPs */}
            {(r.fixed_ips || []).map((f, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Tag
                  color="blue"
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontWeight: 600,
                    fontSize: 12,
                    margin: 0,
                    cursor: 'pointer',
                  }}
                  onClick={() => copyText(f.ip_address)}
                >
                  {f.ip_address}
                </Tag>
                <span style={{ fontSize: 11.5, color: '#64748B' }}>
                  {subnetMap[f.subnet_id] || ''}
                </span>
              </div>
            ))}

            {/* Public Floating IP */}
            {publicFip && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Tag
                  color="orange"
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontWeight: 700,
                    fontSize: 12,
                    margin: 0,
                    cursor: 'pointer',
                  }}
                  onClick={() => copyText(publicFip)}
                >
                  🌐 {publicFip}
                </Tag>
                <span style={{ fontSize: 11, color: '#D97706', fontWeight: 600 }}>
                  {t('Public FIP')}
                </span>
              </div>
            )}

            {(!r.fixed_ips || r.fixed_ips.length === 0) && !publicFip && (
              <span style={{ color: '#94A3B8', fontSize: 12 }}>—</span>
            )}
          </div>
        );
      },
    },
    {
      title: t('Attached Device'),
      key: 'device',
      render: (_, r) => {
        const owner = r.device_owner || '';
        const devId = r.device_id;
        const isCompute = owner.startsWith('compute:');
        const isRouter = owner.startsWith('network:router');
        const isDhcp = owner === 'network:dhcp';
        const isLb = owner.includes('LOADBALANCER') || owner.includes('octavia');

        let badgeColor = 'default';
        let badgeLabel = owner;
        if (isCompute) {
          badgeColor = 'green';
          badgeLabel = t('Compute Instance');
        } else if (isRouter) {
          badgeColor = 'cyan';
          badgeLabel = t('Router Interface');
        } else if (isDhcp) {
          badgeColor = 'purple';
          badgeLabel = 'DHCP Agent';
        } else if (isLb) {
          badgeColor = 'geekblue';
          badgeLabel = t('Load Balancer VIP');
        }

        const devName = isCompute
          ? serverMap[devId]
          : isRouter
          ? routerMap[devId]
          : null;

        const serverObj = isCompute ? serverObjMap[devId] : null;

        return (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Tag color={badgeColor} style={{ fontSize: 11, fontWeight: 600, margin: 0 }}>
                {badgeLabel}
              </Tag>
              {devName && (
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: 12.5,
                    color: isDark ? '#E2E8F0' : '#1E293B',
                  }}
                >
                  {devName}
                </span>
              )}
            </div>
            {serverObj && (
              <div style={{ marginTop: 2, fontSize: 11 }}>
                <span
                  style={{
                    color:
                      serverObj.status === 'ACTIVE'
                        ? '#10B981'
                        : serverObj.status === 'SHUTOFF'
                        ? '#64748B'
                        : '#EF4444',
                    fontWeight: 600,
                  }}
                >
                  ● {serverObj.status}
                </span>
              </div>
            )}
            {devId && !devName && (
              <div className="font-mono" style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                Device ID: {devId.slice(0, 12)}...
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: t('Network'),
      dataIndex: 'network_id',
      render: (netId) => (
        <span style={{ fontWeight: 500, fontSize: 12.5 }}>
          {networkMap[netId] || netId}
        </span>
      ),
    },
    {
      title: t('MAC Address'),
      dataIndex: 'mac_address',
      render: (mac) => (
        <span
          className="font-mono"
          style={{ fontSize: 11.5, color: '#64748B', cursor: 'pointer' }}
          onClick={() => copyText(mac)}
        >
          {mac}
        </span>
      ),
    },
  ];

  const hasActiveFilters = hideShutoff || onlyFip || !showLbs || (focusRouterId && focusRouterId !== 'ALL');

  return (
    <div style={{ padding: 18, background: isDark ? '#0F172A' : '#FFFFFF', minHeight: 600 }}>
      {/* Subheader Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 14,
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: isDark ? '#F8FAFC' : '#0F172A' }}>
            {t('Network Ports')}
          </div>
          <Tag color="blue" style={{ fontSize: 12, fontWeight: 600, margin: 0 }}>
            {filtered.length} / {ports.length} {t('ports')}
          </Tag>

          {/* Active Filter Tags */}
          {hasActiveFilters && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>
                <FilterOutlined style={{ marginRight: 4 }} />
                {t('Active Filters')}:
              </span>
              {hideShutoff && <Tag color="cyan">{t('Active Only')}</Tag>}
              {onlyFip && <Tag color="gold">{t('With FIP Only')}</Tag>}
              {!showLbs && <Tag color="default">{t('LBs Hidden')}</Tag>}
              {focusRouterId && focusRouterId !== 'ALL' && (
                <Tag color="geekblue">
                  {t('Router')}: {routerMap[focusRouterId] || focusRouterId.slice(0, 8)}
                </Tag>
              )}
            </div>
          )}
        </div>

        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
          placeholder={t('Search IP, FIP, MAC, device or port name...')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: 320, borderRadius: 6 }}
        />
      </div>

      <Table
        rowKey="id"
        dataSource={filtered}
        columns={columns}
        pagination={{ pageSize: 15, showSizeChanger: true }}
        size="middle"
        style={{
          borderRadius: 8,
          overflow: 'hidden',
          border: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
        }}
      />
    </div>
  );
}
