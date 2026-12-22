import React from 'react';
import ResourcePage, {
  IdNameCell,
  nameColumn,
  projectColumn,
  statusColumn,
  textColumn,
  useIsAdminPage,
} from '@/components/ResourcePage';
import { useProjectMap } from '@/hooks/useProjectMap';
import { useServiceCheck } from '@/api/core/serviceCheck';
import { t } from '@/core/i18n';
import { adminSuffix, detailPath } from '../common';
import { fetchTapFlows, fetchTapMirrors, fetchTapServices } from './data';
import {
  createTapFlowAction,
  createTapMirrorAction,
  createTapServiceAction,
  deleteTapFlowAction,
  deleteTapMirrorAction,
  deleteTapServiceAction,
  tapFlowRowActions,
  tapMirrorRowActions,
  tapServiceRowActions,
} from './actions';
import {
  DIRECTIONS,
  MIRROR_TYPES,
  VLAN_FILTER_EXT,
  directionText,
  formatDirections,
  isTaasTransition,
  mirrorTypeText,
  taasStatus,
  taasStatusOptions,
} from './helpers';

export const tapServicePath = (id, isAdmin) =>
  `/network/port-mirroring${adminSuffix(isAdmin)}/tap-service/detail/${id}`;
export const tapMirrorPath = (id, isAdmin) => `/network/port-mirroring${adminSuffix(isAdmin)}/tap-mirror/detail/${id}`;

const portCell = (id, name, isAdmin) =>
  id ? <IdNameCell id={id} name={name} href={detailPath('port', id, isAdmin)} bold={false} /> : '-';

const optionsOf = (keys, labels) => keys.map((key) => ({ key, label: labels[key] || key }));

const commonFilters = (isAdmin) =>
  [{ name: 'name', label: t('Name') }, isAdmin && { name: 'project_id', label: t('Project ID') }].filter(Boolean);

/** `noCreate`: the TaaS driver (OVN) cannot create tap services, see PortMirroringPage */
export function TapServicesTab({ noCreate = false } = {}) {
  const projectMap = useProjectMap();
  const isAdminPage = useIsAdminPage();
  return (
    <ResourcePage
      embedded
      aliasPolicy="neutron:get_tap_service"
      title={t('Tap Services')}
      fetch={fetchTapServices}
      isTransition={isTaasTransition}
      columns={({ isAdmin }) =>
        [
          nameColumn({ linkTo: (r) => tapServicePath(r.id, isAdmin) }),
          isAdmin && projectColumn(projectMap),
          textColumn(t('Description'), 'description'),
          {
            title: t('Destination Port'),
            key: 'port_id',
            dataIndex: 'port_name',
            render: (name, r) => portCell(r.port_id, name, isAdmin),
          },
          statusColumn({ textMap: taasStatus() }),
        ].filter(Boolean)
      }
      filterParams={[
        ...commonFilters(isAdminPage),
        { name: 'status', label: t('Status'), options: taasStatusOptions() },
      ]}
      primaryActions={(ctx) => (ctx.isAdmin || noCreate ? [] : [createTapServiceAction(ctx)])}
      batchActions={[deleteTapServiceAction()]}
      rowActions={tapServiceRowActions()}
    />
  );
}

/** Also embedded in the tap service detail page, narrowed to that tap service */
export function TapFlowsTab({ tapServiceId, noCreate = false }) {
  const projectMap = useProjectMap();
  const isAdminPage = useIsAdminPage();
  const vlanFilter = useServiceCheck()(VLAN_FILTER_EXT);
  const directions = directionText();
  return (
    <ResourcePage
      embedded
      aliasPolicy="neutron:get_tap_flow"
      title={t('Tap Flows')}
      fetch={(ctx) => fetchTapFlows(ctx, tapServiceId)}
      deps={[tapServiceId]}
      isTransition={isTaasTransition}
      columns={({ isAdmin }) =>
        [
          nameColumn(),
          isAdmin && projectColumn(projectMap),
          !tapServiceId && {
            title: t('Tap Service'),
            key: 'tap_service_id',
            dataIndex: 'tap_service_name',
            render: (name, r) => (
              <IdNameCell
                id={r.tap_service_id}
                name={name}
                href={tapServicePath(r.tap_service_id, isAdmin)}
                bold={false}
              />
            ),
          },
          {
            title: t('Source Port'),
            key: 'source_port',
            dataIndex: 'source_port_name',
            render: (name, r) => portCell(r.source_port, name, isAdmin),
          },
          textColumn(t('Direction'), 'direction', { render: (v) => directions[v] || v || '-' }),
          vlanFilter && textColumn(t('VLAN Filter'), 'vlan_filter'),
          statusColumn({ textMap: taasStatus() }),
        ].filter(Boolean)
      }
      filterParams={[
        ...commonFilters(isAdminPage),
        { name: 'direction', label: t('Direction'), options: optionsOf(DIRECTIONS, directions) },
        { name: 'status', label: t('Status'), options: taasStatusOptions() },
      ]}
      primaryActions={(ctx) =>
        ctx.isAdmin || noCreate ? [] : [createTapFlowAction(ctx, { tapServiceId, vlanFilter })]
      }
      batchActions={[deleteTapFlowAction()]}
      rowActions={tapFlowRowActions()}
    />
  );
}

export function TapMirrorsTab() {
  const projectMap = useProjectMap();
  const isAdminPage = useIsAdminPage();
  const types = mirrorTypeText();
  return (
    <ResourcePage
      embedded
      aliasPolicy="neutron:get_tap_mirror"
      title={t('Tap Mirrors')}
      fetch={fetchTapMirrors}
      columns={({ isAdmin }) =>
        [
          nameColumn({ linkTo: (r) => tapMirrorPath(r.id, isAdmin) }),
          isAdmin && projectColumn(projectMap),
          textColumn(t('Description'), 'description'),
          {
            title: t('Source Port'),
            key: 'port_id',
            dataIndex: 'port_name',
            render: (name, r) => portCell(r.port_id, name, isAdmin),
          },
          textColumn(t('Mirror Type'), 'mirror_type', { render: (v) => types[v] || v || '-' }),
          textColumn(t('Remote IP'), 'remote_ip'),
          textColumn(t('Directions'), 'directions', { render: formatDirections }),
        ].filter(Boolean)
      }
      filterParams={[
        ...commonFilters(isAdminPage),
        { name: 'mirror_type', label: t('Mirror Type'), options: optionsOf(MIRROR_TYPES, types) },
        { name: 'remote_ip', label: t('Remote IP') },
      ]}
      primaryActions={(ctx) => (ctx.isAdmin ? [] : [createTapMirrorAction(ctx)])}
      batchActions={[deleteTapMirrorAction()]}
      rowActions={tapMirrorRowActions()}
    />
  );
}
