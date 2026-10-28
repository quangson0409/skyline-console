/** Right drawer inspectors (router, network, load balancer, edge, subnet, VM, WAN). */
import React, { useMemo } from 'react';
import {
  Button,
  Input,
  Pagination,
  Tag,
  } from 'antd';
import {
  ApiOutlined,
  DisconnectOutlined,
  ReloadOutlined,
  SearchOutlined,
  SwapOutlined,
  } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import Status from '@/components/Status';
import { t } from '@/core/i18n';
import {
  editRouterAction,
  deleteRouterAction,
  connectSubnetAction,
  disconnectSubnetAction,
  routerStatus,
} from '../Router/actions';
import { checkActionPolicy } from '@/core/policy';
import {
  editNetworkAction,
  createSubnetAction,
  editSubnetAction,
  deleteSubnetAction,
} from '@/pages/Networks/NetworkParts/actions';
import {
  editLoadBalancerAction,
  deleteLoadBalancerAction,
} from '@/pages/Network/LoadBalancers/actions';


/* ---------------- Right Drawer Sub-Inspectors ---------------- */
export const PAGE_SIZE = 6;

export const InspectorWorkloadRow = React.memo(
  ({ vm, onSelectVm, titleText, subText, borderCol, isDark, showSubnetName }) => (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${t('Inspect Instance')} ${vm.name} (${vm.status})`}
      onClick={() => onSelectVm(vm.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectVm(vm.id);
        }
      }}
      style={{
        padding: '8px 10px',
        borderRadius: 8,
        cursor: 'pointer',
        background: vm.isError
          ? isDark
            ? 'rgba(239, 68, 68, 0.15)'
            : '#FEF2F2'
          : isDark
            ? '#1E293B'
            : '#FFFFFF',
        border: `1px solid ${vm.isError ? '#FCA5A5' : borderCol}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <span
          style={{
            fontSize: 13.5,
            fontWeight: 700,
            color: vm.isError ? '#991B1B' : titleText,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: vm.isError
                ? '#EF4444'
                : vm.isShutoff
                  ? '#94A3B8'
                  : '#10B981',
              marginRight: 6,
            }}
          />
          {vm.name}
        </span>
        <Status status={String(vm.status)} />
      </div>
      <div className="font-mono" style={{ fontSize: 12, color: subText, marginTop: 4 }}>
        {showSubnetName
          ? `${vm.fixedAddresses.join(', ') || '-'} · ${vm.subnetName}`
          : `IP: ${vm.ipInSubnet || vm.fixedAddresses.join(', ') || t('No NIC')}`}
      </div>
    </div>
  )
);
InspectorWorkloadRow.displayName = 'InspectorWorkloadRow';

export function RouterInspector({
  data,
  inspectorSearch,
  setInspectorSearch,
  inspectorPage,
  setInspectorPage,
  onSelectVm,
  onSelectSubnet,
  onAction,
  titleText,
  subText,
  borderCol,
  isDark,
}) {
  const { router, connSubnets, attachedVms } = data;
  const q = inspectorSearch.trim().toLowerCase();
  const filteredVms = useMemo(
    () =>
      attachedVms.filter(
        (v) =>
          !q ||
          v.name.toLowerCase().includes(q) ||
          v.fixedAddresses.some((ip) => ip.toLowerCase().includes(q)) ||
          v.floatingAddresses.some((ip) => ip.toLowerCase().includes(q))
      ),
    [attachedVms, q]
  );
  const pagedVms = useMemo(
    () => filteredVms.slice((inspectorPage - 1) * PAGE_SIZE, inspectorPage * PAGE_SIZE),
    [filteredVms, inspectorPage]
  );

  const canConnect = checkActionPolicy(connectSubnetAction(router.raw));
  const canDisconnect = checkActionPolicy(disconnectSubnetAction(router.raw));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#F8FAFC',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 16.5, fontWeight: 700, color: titleText }}>{router.name}</div>
            <div className="font-mono" style={{ fontSize: 12, color: subText, marginTop: 2 }}>
              SNAT: {router.extFixedIps[0] || '-'} · {attachedVms.length} VMs
            </div>
          </div>
          <Tag color={router.isError ? 'error' : 'success'} style={{ fontWeight: 700 }}>
            {routerStatus()[router.status] || router.status}
          </Tag>
        </div>
        <div style={{ marginTop: 8 }}>
          <Link
            to={`/network/router/detail/${router.id}`}
            style={{ fontSize: 13, fontWeight: 600, color: '#0068FF' }}
          >
            {t('View Full Router Detail')} →
          </Link>
        </div>
      </div>

      {/* Connected Subnets Strip */}
      <div style={{ padding: '12px 16px', borderBottom: `1px solid ${borderCol}` }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginBottom: 8,
          }}
        >
          {t('CONNECTED SUBNETS')} ({connSubnets.length})
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {connSubnets.map((s) => (
            <div
              key={s.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectSubnet(s.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSubnet(s.id);
                }
              }}
              style={{
                padding: '4px 8px',
                borderRadius: 6,
                background: isDark ? '#1E293B' : '#EFF6FF',
                border: '1px solid #93C5FD',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 600,
                color: '#0052CC',
              }}
            >
              {s.name} <span className="font-mono">({s.cidr})</span>
            </div>
          ))}
        </div>
      </div>

      {/* Searchable & Paginated Workloads */}
      <div style={{ padding: 16, flex: 1, overflowY: 'auto' }}>
        <Input
          allowClear
          size="small"
          name="routerWorkloadFilter"
          aria-label={t('Filter attached instances by name or IP')}
          prefix={<SearchOutlined style={{ color: '#64748B' }} />}
          placeholder={t('Filter attached instances by name or IP...')}
          value={inspectorSearch}
          onChange={(e) => {
            setInspectorSearch(e.target.value);
            setInspectorPage(1);
          }}
          style={{ marginBottom: 12, borderRadius: 6, fontSize: 12.5 }}
        />

        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginBottom: 8,
          }}
        >
          {t('ATTACHED WORKLOADS')} ({filteredVms.length})
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {pagedVms.map((vm) => (
            <InspectorWorkloadRow
              key={vm.id}
              vm={vm}
              onSelectVm={onSelectVm}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
              showSubnetName
            />
          ))}
        </div>

        {filteredVms.length > PAGE_SIZE && (
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'center' }}>
            <Pagination
              size="small"
              current={inspectorPage}
              pageSize={PAGE_SIZE}
              total={filteredVms.length}
              onChange={(p) => setInspectorPage(p)}
              showSizeChanger={false}
            />
          </div>
        )}
      </div>

      {/* Bottom Router Actions */}
      <div
        style={{
          padding: 14,
          borderTop: `1px solid ${borderCol}`,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 8,
        }}
      >
        {canConnect && (
          <Button
            type="primary"
            onClick={() => onAction(connectSubnetAction(router.raw), router.raw)}
            style={{ borderRadius: 7, fontWeight: 600, background: '#0068FF' }}
          >
            + {t('Attach Subnet')}
          </Button>
        )}
        {canDisconnect && connSubnets.length > 0 && (
          <Button
            onClick={() => onAction(disconnectSubnetAction(router.raw), router.raw)}
            style={{ borderRadius: 7, fontWeight: 600 }}
          >
            {t('Detach Subnet')}
          </Button>
        )}
        <Button
          onClick={() => onAction(editRouterAction(), router.raw)}
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Edit Router')}
        </Button>
        <Button
          danger
          onClick={() => onAction(deleteRouterAction(), router.raw)}
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Delete Router')}
        </Button>
      </div>
    </div>
  );
}

export function VpcInspector({
  data,
  onSelectSubnet,
  onAction,
  titleText,
  subText,
  borderCol,
  isDark,
}) {
  const { vpc, network, subnets, connRouters } = data;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#F0F9FF',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 16.5, fontWeight: 700, color: titleText }}>{vpc.name}</div>
            <div className="font-mono" style={{ fontSize: 12, color: subText, marginTop: 2 }}>
              ID: {vpc.id.slice(0, 14)}… · {subnets.length} Subnets
            </div>
          </div>
          <Tag color="blue" style={{ fontWeight: 700 }}>
            VPC / Network
          </Tag>
        </div>
        <div style={{ marginTop: 8 }}>
          <Link
            to={`/network/networks/detail/${vpc.id}`}
            style={{ fontSize: 13, fontWeight: 600, color: '#0284C7' }}
          >
            {t('View Network Details')} →
          </Link>
        </div>
      </div>

      <div style={{ padding: 16, flex: 1, overflowY: 'auto' }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginBottom: 8,
          }}
        >
          {t('SUBNETS')} ({subnets.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {subnets.map((s) => (
            <div
              key={s.id}
              onClick={() => onSelectSubnet(s.id)}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid #BAE6FD',
                background: isDark ? '#1E293B' : '#F0F9FF',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0369A1' }}>{s.name}</div>
              <div className="font-mono" style={{ fontSize: 12, color: '#0284C7', marginTop: 2 }}>
                CIDR: {s.cidr} · GW: {s.gatewayIp || '-'}
              </div>
            </div>
          ))}
        </div>

        {connRouters?.length > 0 && (
          <>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: '#475569',
                letterSpacing: '0.04em',
                marginTop: 18,
                marginBottom: 8,
              }}
            >
              {t('CONNECTED ROUTERS')} ({connRouters.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {connRouters.map((r) => (
                <div
                  key={r.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${borderCol}`,
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  {r.name}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div
        style={{
          padding: 14,
          borderTop: `1px solid ${borderCol}`,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 8,
        }}
      >
        <Button
          type="primary"
          onClick={() =>
            onAction(createSubnetAction({ isAdmin: false }, network), network)
          }
          style={{ borderRadius: 7, fontWeight: 600, background: '#0284C7' }}
        >
          + {t('Create Subnet')}
        </Button>
        <Button
          onClick={() =>
            onAction(editNetworkAction({ isAdmin: false }), network)
          }
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Edit Network')}
        </Button>
      </div>
    </div>
  );
}

export function LbInspector({ data, onAction, titleText, subText, borderCol, isDark }) {
  const { lb } = data;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#FAF5FF',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 16.5, fontWeight: 700, color: titleText }}>
              {lb.name || lb.id.slice(0, 12)}
            </div>
            <div className="font-mono" style={{ fontSize: 12, color: '#7C3AED', marginTop: 2 }}>
              VIP: {lb.vip_address || '-'}
            </div>
          </div>
          <Tag
            color={lb.operating_status === 'ONLINE' ? 'success' : 'purple'}
            style={{ fontWeight: 700 }}
          >
            {lb.provisioning_status || '-'}
          </Tag>
        </div>
        <div style={{ marginTop: 8 }}>
          <Link
            to={`/network/load-balancers/detail/${lb.id}`}
            style={{ fontSize: 13, fontWeight: 600, color: '#7C3AED' }}
          >
            {t('View Load Balancer Details')} →
          </Link>
        </div>
      </div>

      <div style={{ padding: 16, flex: 1, overflowY: 'auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${borderCol}` }}>
            <div style={{ fontSize: 11, color: subText }}>{t('VIP SUBNET')}</div>
            <div className="font-mono" style={{ fontSize: 12.5, fontWeight: 600, color: titleText }}>
              {lb.vip_subnet_id || '-'}
            </div>
          </div>
          <div style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${borderCol}` }}>
            <div style={{ fontSize: 11, color: subText }}>{t('PROVIDER')}</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: titleText }}>
              {lb.provider || '-'}
            </div>
          </div>
        </div>
      </div>

      <div
        style={{
          padding: 14,
          borderTop: `1px solid ${borderCol}`,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 8,
        }}
      >
        <Button
          onClick={() => onAction(editLoadBalancerAction(), lb)}
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Edit LB')}
        </Button>
        <Button
          danger
          onClick={() => onAction(deleteLoadBalancerAction(), lb)}
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Delete LB')}
        </Button>
      </div>
    </div>
  );
}

export function EdgeInspector({ data, onDeleteEdge, onResetEdgeOffset, hasOffset, titleText, subText, borderCol, isDark }) {
  const { edge, srcName, srcKind, tgtName, tgtKind } = data;
  const isSdn = edge.isSdn;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#F8FAFC',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: titleText }}>
              {t('Network Connection Link')}
            </div>
            <div style={{ fontSize: 12, color: subText, marginTop: 2 }}>
              {edge.kind === 'router-subnet'
                ? t('L3 Router Interface Link')
                : edge.kind === 'subnet-vm'
                  ? t('Compute VIF / Port Attachment')
                  : edge.kind === 'wan-router'
                    ? t('External Internet Gateway')
                    : t('SDN Topology Link')}
            </div>
          </div>
          <Tag color={isSdn ? 'purple' : 'blue'} style={{ fontWeight: 700 }}>
            {isSdn ? 'SDN VIRTUAL' : 'ACTIVE INTERFACE'}
          </Tag>
        </div>
      </div>

      <div
        style={{
          padding: 16,
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {/* Source Endpoint Card */}
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            border: `1px solid ${borderCol}`,
            background: isDark ? '#1E293B' : '#FFFFFF',
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', letterSpacing: '0.04em' }}>
            {t('Source Endpoint')}: {srcKind}
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: titleText, marginTop: 4 }}>
            {srcName}
          </div>
        </div>

        {/* Center Arrow Indicator */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            color: '#94A3B8',
          }}
        >
          <div style={{ height: 1, flex: 1, background: borderCol }} />
          <SwapOutlined style={{ fontSize: 16, color: '#0068FF' }} />
          <div style={{ height: 1, flex: 1, background: borderCol }} />
        </div>

        {/* Target Endpoint Card */}
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            border: `1px solid ${borderCol}`,
            background: isDark ? '#1E293B' : '#FFFFFF',
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', letterSpacing: '0.04em' }}>
            {t('Target Endpoint')}: {tgtKind}
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: titleText, marginTop: 4 }}>
            {tgtName}
          </div>
        </div>

        {/* Pill IP detail */}
        {edge.pillText && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: isDark ? '#1E293B' : '#EFF6FF',
              border: '1px solid #BFDBFE',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
              {t('Assigned Address')}:
            </span>
            <span
              className="font-mono"
              style={{ fontSize: 13, fontWeight: 700, color: '#0052CC' }}
            >
              {edge.pillText}
            </span>
          </div>
        )}
      </div>

      {/* Connection Action Bar */}
      <div style={{ padding: 14, borderTop: `1px solid ${borderCol}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {hasOffset && (
          <Button
            block
            icon={<ReloadOutlined />}
            onClick={() => onResetEdgeOffset?.(edge.id)}
            style={{ height: 38, borderRadius: 8, fontWeight: 600, fontSize: 12.5 }}
          >
            {t('Reset Line Curve')}
          </Button>
        )}
        <Button
          danger
          type="primary"
          block
          icon={<DisconnectOutlined />}
          onClick={() => onDeleteEdge(edge)}
          style={{ height: 42, borderRadius: 8, fontWeight: 700, fontSize: 13 }}
        >
          {t('Delete Connection')}
        </Button>
      </div>
    </div>
  );
}

export function SubnetInspector({
  data,
  inspectorSearch,
  setInspectorSearch,
  inspectorPage,
  setInspectorPage,
  onSelectVm,
  onOpenSdnModal,
  onAction,
  titleText,
  subText,
  borderCol,
  isDark,
}) {
  const { subnet, attachedVms } = data;
  const q = inspectorSearch.trim().toLowerCase();
  const filteredVms = useMemo(
    () =>
      attachedVms.filter(
        (v) =>
          !q ||
          v.name.toLowerCase().includes(q) ||
          v.fixedAddresses.some((ip) => ip.toLowerCase().includes(q))
      ),
    [attachedVms, q]
  );
  const pagedVms = useMemo(
    () => filteredVms.slice((inspectorPage - 1) * PAGE_SIZE, inspectorPage * PAGE_SIZE),
    [filteredVms, inspectorPage]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#F8FAFC',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ fontSize: 16.5, fontWeight: 700, color: titleText }}>{subnet.name}</div>
        <div className="font-mono" style={{ fontSize: 12.5, color: '#0052CC', marginTop: 2 }}>
          CIDR: {subnet.cidr} · GW: {subnet.gatewayIp}
        </div>
        <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
          {subnet.networkId && subnet.networkId !== 'vpc-unattached' && (
            <Link
              to={`/network/networks/detail/${subnet.networkId}`}
              style={{ fontSize: 13, fontWeight: 600, color: '#0068FF' }}
            >
              {t('Open Network')}: {subnet.networkName} →
            </Link>
          )}
          {!subnet.isUnattachedPool && onOpenSdnModal && (
            <Button
              size="small"
              type="primary"
              icon={<ApiOutlined />}
              onClick={() =>
                onOpenSdnModal({ linkKind: 'vm-subnet', subnetId: subnet.id })
              }
              style={{ borderRadius: 6, fontSize: 12, fontWeight: 600, background: '#0068FF' }}
            >
              + {t('Connect VM (SDN)')}
            </Button>
          )}
        </div>
      </div>

      <div style={{ padding: 16, flex: 1, overflowY: 'auto' }}>
        <Input
          allowClear
          size="small"
          name="subnetWorkloadFilter"
          aria-label={t('Filter instances in this subnet')}
          prefix={<SearchOutlined style={{ color: '#64748B' }} />}
          placeholder={t('Filter instances in this subnet...')}
          value={inspectorSearch}
          onChange={(e) => {
            setInspectorSearch(e.target.value);
            setInspectorPage(1);
          }}
          style={{ marginBottom: 12, borderRadius: 6, fontSize: 12.5 }}
        />

        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginBottom: 8,
          }}
        >
          {t('SUBNET INSTANCES')} ({filteredVms.length})
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {pagedVms.map((vm) => (
            <InspectorWorkloadRow
              key={vm.id}
              vm={vm}
              onSelectVm={onSelectVm}
              titleText={titleText}
              subText={subText}
              borderCol={borderCol}
              isDark={isDark}
              showSubnetName={false}
            />
          ))}
        </div>

        {filteredVms.length > PAGE_SIZE && (
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'center' }}>
            <Pagination
              size="small"
              current={inspectorPage}
              pageSize={PAGE_SIZE}
              total={filteredVms.length}
              onChange={(p) => setInspectorPage(p)}
              showSizeChanger={false}
            />
          </div>
        )}
      </div>

      {/* Bottom Subnet Actions */}
      <div
        style={{
          padding: 14,
          borderTop: `1px solid ${borderCol}`,
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 8,
        }}
      >
        <Button
          onClick={() =>
            onAction(editSubnetAction({ isAdmin: false }), subnet.raw || subnet)
          }
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Edit Subnet')}
        </Button>
        <Button
          danger
          onClick={() =>
            onAction(deleteSubnetAction({ isAdmin: false }), subnet.raw || subnet)
          }
          style={{ borderRadius: 7, fontWeight: 600 }}
        >
          {t('Delete Subnet')}
        </Button>
      </div>
    </div>
  );
}

export function VmInspector({
  data,
  onSelectSubnet,
  onOpenSdnModal,
  titleText,
  subText,
  borderCol,
  isDark,
}) {
  const { vm, attachedSubnets } = data;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#F8FAFC',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 16.5, fontWeight: 700, color: titleText }}>{vm.name}</div>
          <Status status={String(vm.status)} />
        </div>
        <div className="font-mono" style={{ fontSize: 12, color: subText, marginTop: 4 }}>
          UUID: {vm.id}
        </div>
        <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link
            to={`/compute/instance/detail/${vm.id}`}
            style={{ fontSize: 13, fontWeight: 600, color: '#0068FF' }}
          >
            {t('Open Instance Detail')} →
          </Link>
          {onOpenSdnModal && (
            <Button
              size="small"
              type="primary"
              icon={<ApiOutlined />}
              onClick={() => onOpenSdnModal({ linkKind: 'vm-subnet', vmId: vm.id })}
              style={{ borderRadius: 6, fontSize: 12, fontWeight: 600, background: '#0068FF' }}
            >
              + {t('Connect SDN NIC')}
            </Button>
          )}
        </div>
      </div>

      <div style={{ padding: 16, flex: 1, overflowY: 'auto' }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginBottom: 8,
          }}
        >
          {t('NETWORK INTERFACES')} ({vm.nicCount})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {!vm.hasNic && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: '#EEF2FF',
                border: '1px dashed #818CF8',
                fontSize: 12.5,
                color: '#4F46E5',
                fontWeight: 600,
              }}
            >
              {t('This instance has no NIC attached. Drag its SDN port to a Subnet or click "+ Connect SDN NIC" above.')}
            </div>
          )}
          {vm.fixedAddresses.map((ip) => (
            <div
              key={ip}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: `1px solid ${borderCol}`,
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: 12.5,
                fontWeight: 600,
                color: titleText,
              }}
            >
              Fixed IP: {ip}
            </div>
          ))}
          {vm.floatingAddresses.map((fip) => (
            <div
              key={fip}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: '#ECFDF5',
                border: '1px solid #A7F3D0',
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: 12.5,
                fontWeight: 700,
                color: '#059669',
              }}
            >
              Floating IP: {fip}
            </div>
          ))}
        </div>

        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginTop: 18,
            marginBottom: 8,
          }}
        >
          {t('ATTACHED SUBNETS')} ({attachedSubnets.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {attachedSubnets.map((s) => (
            <div
              key={s.id}
              onClick={() => onSelectSubnet(s.id)}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid #93C5FD',
                background: '#EFF6FF',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 600,
                color: '#0052CC',
              }}
            >
              {s.name} <span className="font-mono">({s.cidr})</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function WanInspector({ data, onSelectRouter, titleText, subText, borderCol, isDark }) {
  const { wan, connRouters } = data;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          padding: 16,
          background: isDark ? '#0F172A' : '#F8FAFC',
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div style={{ fontSize: 16.5, fontWeight: 700, color: titleText }}>{wan.name}</div>
        <div className="font-mono" style={{ fontSize: 12, color: subText, marginTop: 4 }}>
          UUID: {wan.id}
        </div>
      </div>
      <div style={{ padding: 16, flex: 1, overflowY: 'auto' }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: '#475569',
            letterSpacing: '0.04em',
            marginBottom: 8,
          }}
        >
          {t('CONNECTED ROUTER GATEWAYS')} ({connRouters.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {connRouters.map((r) => (
            <div
              key={r.id}
              onClick={() => onSelectRouter(r.id)}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: `1px solid ${borderCol}`,
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 700, color: titleText }}>{r.name}</div>
              <div className="font-mono" style={{ fontSize: 12, color: '#0052CC', marginTop: 2 }}>
                SNAT: {r.extFixedIps[0] || '-'}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
