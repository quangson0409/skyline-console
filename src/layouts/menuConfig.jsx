import React from 'react';
import {
  HomeOutlined,
  DesktopOutlined,
  DatabaseOutlined,
  GlobalOutlined,
  SwitcherOutlined,
  ContainerOutlined,
  AppstoreOutlined,
  DatabaseFilled,
  MessageOutlined,
  CreditCardOutlined,
  SettingOutlined,
  DeploymentUnitOutlined,
  LockOutlined,
  DashboardOutlined,
  ToolOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';

/**
 * OpenStack Skyline Console Navigation Structure
 * Synchronized 1:1 with legacy skyline-console src/layouts/menu.jsx & admin-menu.jsx
 */

// Helper to determine if a URL belongs to Administrator scope
export const isAdminPath = (url = '') => url.includes('admin');

export const getTenantMenu = (t = (s) => s) => [
  {
    key: '/base/overview',
    path: '/base/overview',
    label: t('Home'),
    icon: <HomeOutlined />,
  },
  {
    key: 'compute',
    label: t('Compute'),
    icon: <DesktopOutlined />,
    children: [
      {
        key: '/compute/instance',
        path: '/compute/instance',
        label: t('Instances'),
      },
      {
        key: '/compute/instance-snapshot',
        path: '/compute/instance-snapshot',
        label: t('Instance Snapshots'),
      },
      {
        key: '/compute/flavor',
        path: '/compute/flavor',
        label: t('Flavors'),
      },
      {
        key: '/compute/server-group',
        path: '/compute/server-group',
        label: t('Server Groups'),
      },
      {
        key: '/compute/image',
        path: '/compute/image',
        label: t('Images'),
      },
      {
        key: '/compute/keypair',
        path: '/compute/keypair',
        label: t('Key Pairs'),
      },
    ],
  },
  {
    key: 'storage',
    label: t('Storage'),
    icon: <DatabaseOutlined />,
    children: [
      {
        key: '/storage/volume',
        path: '/storage/volume',
        label: t('Volumes'),
      },
      {
        key: '/storage/backup',
        path: '/storage/backup',
        label: t('Volume Backups'),
      },
      {
        key: '/storage/backup-schedule',
        path: '/storage/backup-schedule',
        label: t('Backup Schedules'),
      },
      {
        key: '/storage/snapshot',
        path: '/storage/snapshot',
        label: t('Volume Snapshots'),
      },
      {
        key: '/storage/container',
        path: '/storage/container',
        label: t('Object Storage'),
      },
    ],
  },
  {
    key: 'network',
    label: t('Network'),
    icon: <GlobalOutlined />,
    children: [
      {
        key: '/network/networks',
        path: '/network/networks',
        label: t('Networks'),
      },
      {
        key: '/network/port',
        path: '/network/port',
        label: t('Ports'),
      },
      {
        key: '/network/qos-policy',
        path: '/network/qos-policy',
        label: t('QoS Policies'),
      },
      {
        key: '/network/router',
        path: '/network/router',
        label: t('Routers'),
      },
      {
        key: '/network/floatingip',
        path: '/network/floatingip',
        label: t('Floating IPs'),
      },
      {
        key: '/network/topo',
        path: '/network/topo',
        label: t('Topology'),
      },
      {
        key: '/network/load-balancers',
        path: '/network/load-balancers',
        label: t('Load Balancers'),
      },
      {
        key: '/network/certificate',
        path: '/network/certificate',
        label: t('Certificates'),
      },
      {
        key: '/network/vpn',
        path: '/network/vpn',
        label: t('VPNs'),
      },
      {
        key: '/network/security-group',
        path: '/network/security-group',
        label: t('Security Groups'),
      },
      {
        key: '/network/firewall',
        path: '/network/firewall',
        label: t('Firewalls'),
      },
      {
        key: '/network/port-mirroring',
        path: '/network/port-mirroring',
        label: t('Port Mirroring'),
      },
      {
        key: '/network/dns/zones',
        path: '/network/dns/zones',
        label: t('DNS Zones'),
      },
      {
        key: '/network/dns/reverse',
        path: '/network/dns/reverse',
        label: t('DNS Reverse'),
      },
    ],
  },
  {
    key: 'share',
    label: t('Share File Storage'),
    icon: <SwitcherOutlined />,
    children: [
      {
        key: '/share/share',
        path: '/share/share',
        label: t('Shares'),
      },
      {
        key: '/share/share-network',
        path: '/share/share-network',
        label: t('Share Networks'),
      },
      {
        key: '/share/share-group',
        path: '/share/share-group',
        label: t('Share Groups'),
      },
    ],
  },
  {
    key: 'key-manager',
    label: t('Key Manager'),
    icon: <LockOutlined />,
    children: [
      {
        key: '/key-manager/secret',
        path: '/key-manager/secret',
        label: t('Secrets'),
      },
    ],
  },
  {
    key: 'heat',
    label: t('Orchestration'),
    icon: <AppstoreOutlined />,
    children: [
      {
        key: '/heat/stack',
        path: '/heat/stack',
        label: t('Stacks'),
      },
    ],
  },
  {
    key: 'database',
    label: t('Databases'),
    icon: <DatabaseFilled />,
    children: [
      {
        key: '/database/instances',
        path: '/database/instances',
        label: t('Database Instances'),
      },
      {
        key: '/database/backups',
        path: '/database/backups',
        label: t('Backups'),
      },
      {
        key: '/database/configurations',
        path: '/database/configurations',
        label: t('Configurations'),
      },
    ],
  },
  {
    key: 'messaging',
    label: t('Messaging'),
    icon: <MessageOutlined />,
    children: [
      {
        key: '/messaging/queues',
        path: '/messaging/queues',
        label: t('Queues'),
      },
    ],
  },
  {
    key: 'container',
    label: t('Containers'),
    icon: <ContainerOutlined />,
    children: [
      {
        key: '/container-service/containers',
        path: '/container-service/containers',
        label: t('Zun Containers'),
      },
      {
        key: '/container-service/capsules',
        path: '/container-service/capsules',
        label: t('Capsules'),
      },
      {
        key: '/container-infra/clusters',
        path: '/container-infra/clusters',
        label: t('Clusters'),
      },
      {
        key: '/container-infra/cluster-template',
        path: '/container-infra/cluster-template',
        label: t('Cluster Templates'),
      },
    ],
  },
  {
    key: 'maintenance',
    label: t('Maintenance'),
    icon: <ToolOutlined />,
    children: [
      { key: '/management/recycle-bin', path: '/management/recycle-bin', label: t('Recycle Bin') },
      { key: '/management/audit-logs', path: '/management/audit-logs', label: t('My Activity') },
      { key: '/management/request', path: '/management/request', label: t('Requests') },
    ],
  },
];

export const getAdminMenu = (t = (s) => s) => [
  {
    key: '/base/overview-admin',
    path: '/base/overview-admin',
    label: t('Home'),
    icon: <HomeOutlined />,
  },
  {
    key: 'computeAdmin',
    label: t('Compute'),
    icon: <DesktopOutlined />,
    children: [
      {
        key: '/compute/instance-admin',
        path: '/compute/instance-admin',
        label: t('Instances'),
      },
      {
        key: '/compute/instance-snapshot-admin',
        path: '/compute/instance-snapshot-admin',
        label: t('Instance Snapshots'),
      },
      {
        key: '/compute/flavor-admin',
        path: '/compute/flavor-admin',
        label: t('Flavors'),
      },
      {
        key: '/compute/server-group-admin',
        path: '/compute/server-group-admin',
        label: t('Server Groups'),
      },
      {
        key: '/compute/image-admin',
        path: '/compute/image-admin',
        label: t('Images'),
      },
      {
        key: '/compute/hypervisors-admin',
        path: '/compute/hypervisors-admin',
        label: t('Hypervisors'),
      },
      {
        key: '/compute/aggregates-admin',
        path: '/compute/aggregates-admin',
        label: t('Host Aggregates'),
      },
      {
        key: '/compute/baremetal-node-admin',
        path: '/compute/baremetal-node-admin',
        label: t('Bare Metal Nodes'),
      },
    ],
  },
  {
    key: 'storageAdmin',
    label: t('Storage'),
    icon: <DatabaseOutlined />,
    children: [
      {
        key: '/storage/volume-admin',
        path: '/storage/volume-admin',
        label: t('Volumes'),
      },
      {
        key: '/storage/backup-admin',
        path: '/storage/backup-admin',
        label: t('Volume Backups'),
      },
      {
        key: '/storage/backup-schedule-admin',
        path: '/storage/backup-schedule-admin',
        label: t('Backup Schedules'),
      },
      {
        key: '/storage/snapshot-admin',
        path: '/storage/snapshot-admin',
        label: t('Volume Snapshots'),
      },
      {
        key: '/storage/volume-type-admin',
        path: '/storage/volume-type-admin',
        label: t('Volume Types'),
      },
      {
        key: '/storage/storage-admin',
        path: '/storage/storage-admin',
        label: t('Storage Backends'),
      },
    ],
  },
  {
    key: 'networkAdmin',
    label: t('Network'),
    icon: <GlobalOutlined />,
    children: [
      {
        key: '/network/networks-admin',
        path: '/network/networks-admin',
        label: t('Networks'),
      },
      {
        key: '/network/port-admin',
        path: '/network/port-admin',
        label: t('Ports'),
      },
      {
        key: '/network/qos-policy-admin',
        path: '/network/qos-policy-admin',
        label: t('QoS Policies'),
      },
      {
        key: '/network/router-admin',
        path: '/network/router-admin',
        label: t('Routers'),
      },
      {
        key: '/network/floatingip-admin',
        path: '/network/floatingip-admin',
        label: t('Floating IPs'),
      },
      {
        key: '/network/load-balancers-admin',
        path: '/network/load-balancers-admin',
        label: t('Load Balancers'),
      },
      {
        key: '/network/vpn-admin',
        path: '/network/vpn-admin',
        label: t('VPNs'),
      },
      {
        key: '/network/security-group-admin',
        path: '/network/security-group-admin',
        label: t('Security Groups'),
      },
      {
        key: '/network/network-log-admin',
        path: '/network/network-log-admin',
        label: t('Network Logs'),
      },
      {
        key: '/network/port-mirroring-admin',
        path: '/network/port-mirroring-admin',
        label: t('Port Mirroring'),
      },
      {
        key: '/network/rbac-policies-admin',
        path: '/network/rbac-policies-admin',
        label: t('RBAC Policies'),
      },
      {
        key: '/network/firewall-admin',
        path: '/network/firewall-admin',
        label: t('Firewalls'),
      },
      {
        key: '/network/dns-admin/zones',
        path: '/network/dns-admin/zones',
        label: t('DNS Zones'),
      },
    ],
  },
  {
    key: 'shareAdmin',
    label: t('Share File Storage'),
    icon: <SwitcherOutlined />,
    children: [
      {
        key: '/share/share-admin',
        path: '/share/share-admin',
        label: t('Shares'),
      },
      {
        key: '/share/share-type-admin',
        path: '/share/share-type-admin',
        label: t('Share Types'),
      },
      {
        key: '/share/share-group-type-admin',
        path: '/share/share-group-type-admin',
        label: t('Share Group Types'),
      },
      {
        key: '/share/share-network-admin',
        path: '/share/share-network-admin',
        label: t('Share Networks'),
      },
      {
        key: '/share/share-server-admin',
        path: '/share/share-server-admin',
        label: t('Share Servers'),
      },
      {
        key: '/share/share-instance-admin',
        path: '/share/share-instance-admin',
        label: t('Share Instances'),
      },
      {
        key: '/share/share-group-admin',
        path: '/share/share-group-admin',
        label: t('Share Groups'),
      },
      {
        key: '/share/storage-admin',
        path: '/share/storage-admin',
        label: t('Storage Backends'),
      },
    ],
  },
  {
    key: 'identityAdmin',
    label: t('Identity'),
    icon: <CreditCardOutlined />,
    children: [
      {
        key: '/identity/domain-admin',
        path: '/identity/domain-admin',
        label: t('Domains'),
      },
      {
        key: '/identity/project-admin',
        path: '/identity/project-admin',
        label: t('Projects'),
      },
      {
        key: '/identity/user-admin',
        path: '/identity/user-admin',
        label: t('Users'),
      },
      {
        key: '/identity/user-group-admin',
        path: '/identity/user-group-admin',
        label: t('User Groups'),
      },
      {
        key: '/identity/role-admin',
        path: '/identity/role-admin',
        label: t('Roles'),
      },
      {
        key: '/management/request-admin',
        path: '/management/request-admin',
        label: t('Request Approval'),
      },
    ],
  },
  {
    key: 'databaseAdmin',
    label: t('Databases'),
    icon: <DatabaseFilled />,
    children: [
      {
        key: '/database/instances-admin',
        path: '/database/instances-admin',
        label: t('Database Instances'),
      },
    ],
  },
  {
    key: 'monitorCenterAdmin',
    label: t('Monitor Center'),
    icon: <DashboardOutlined />,
    children: [
      { key: '/monitor-center/overview-admin', path: '/monitor-center/overview-admin', label: t('Monitor Overview') },
      {
        key: '/monitor-center/physical-node-admin',
        path: '/monitor-center/physical-node-admin',
        label: t('Physical Nodes'),
      },
      {
        key: '/monitor-center/storage-cluster-admin',
        path: '/monitor-center/storage-cluster-admin',
        label: t('Storage Clusters'),
      },
      {
        key: '/monitor-center/openstack-service-admin',
        path: '/monitor-center/openstack-service-admin',
        label: t('OpenStack Services'),
      },
      {
        key: '/monitor-center/other-service-admin',
        path: '/monitor-center/other-service-admin',
        label: t('Other Services'),
      },
    ],
  },
  {
    key: 'maintenanceAdmin',
    label: t('Maintenance'),
    icon: <ToolOutlined />,
    children: [
      { key: '/management/recycle-bin-admin', path: '/management/recycle-bin-admin', label: t('Recycle Bin') },
      { key: '/management/audit-logs-admin', path: '/management/audit-logs-admin', label: t('Audit Logs') },
    ],
  },
  {
    key: 'configurationAdmin',
    label: t('Global Settings'),
    icon: <SettingOutlined />,
    children: [
      {
        key: '/configuration-admin/info',
        path: '/configuration-admin/info',
        label: t('System Info'),
      },
      {
        key: '/configuration-admin/setting',
        path: '/configuration-admin/setting',
        label: t('System Config'),
      },
      {
        key: '/configuration-admin/metadata',
        path: '/configuration-admin/metadata',
        label: t('Metadata Definitions'),
      },
    ],
  },
  {
    key: 'messagingAdmin',
    label: t('Messaging'),
    icon: <MessageOutlined />,
    children: [
      {
        key: '/messaging/queues-admin',
        path: '/messaging/queues-admin',
        label: t('Queues'),
      },
    ],
  },
  {
    key: 'containerAdmin',
    label: t('Containers'),
    icon: <ContainerOutlined />,
    children: [
      {
        key: '/container-service/containers-admin',
        path: '/container-service/containers-admin',
        label: t('Zun Containers'),
      },
      {
        key: '/container-service/hosts-admin',
        path: '/container-service/hosts-admin',
        label: t('Hosts'),
      },
      {
        key: '/container-service/services-admin',
        path: '/container-service/services-admin',
        label: t('Services'),
      },
      {
        key: '/container-infra/clusters-admin',
        path: '/container-infra/clusters-admin',
        label: t('Clusters'),
      },
      {
        key: '/container-infra/cluster-template-admin',
        path: '/container-infra/cluster-template-admin',
        label: t('Cluster Templates'),
      },
    ],
  },
  {
    key: 'masakariAdmin',
    label: t('Instance-HA'),
    icon: <DeploymentUnitOutlined />,
    children: [
      {
        key: '/ha/segments-admin',
        path: '/ha/segments-admin',
        label: t('Segments'),
      },
      {
        key: '/ha/hosts-admin',
        path: '/ha/hosts-admin',
        label: t('Hosts'),
      },
      {
        key: '/ha/notifications-admin',
        path: '/ha/notifications-admin',
        label: t('Notifications'),
      },
    ],
  },
  {
    key: 'optimizationAdmin',
    label: t('Optimization'),
    icon: <ThunderboltOutlined />,
    children: [
      {
        key: '/optimization/audit-templates-admin',
        path: '/optimization/audit-templates-admin',
        label: t('Audit Templates'),
      },
      {
        key: '/optimization/audits-admin',
        path: '/optimization/audits-admin',
        label: t('Audits'),
      },
      {
        key: '/optimization/action-plans-admin',
        path: '/optimization/action-plans-admin',
        label: t('Action Plans'),
      },
      {
        key: '/optimization/goals-admin',
        path: '/optimization/goals-admin',
        label: t('Goals & Strategies'),
      },
      {
        key: '/optimization/strategies-admin',
        path: '/optimization/strategies-admin',
        label: t('Strategies'),
      },
    ],
  },
];

/**
 * Service availability per menu path (legacy menu.jsx / admin-menu.jsx `endpoints`).
 * Keys are matched exactly or as a "/"-prefix; the value is a key of the skyline profile endpoints.
 */
export const MENU_ENDPOINTS = {
  '/storage/volume': 'cinder',
  '/storage/backup': 'cinder',
  '/storage/backup-schedule': 'cinder',
  '/storage/snapshot': 'cinder',
  '/storage/container': 'swift',
  '/network/qos-policy': 'neutron_qos',
  '/network/load-balancers': 'octavia',
  '/network/certificate': 'barbican',
  '/network/vpn': 'neutron_vpn',
  '/network/firewall': 'neutron_firewall',
  '/network/firewall-policy': 'neutron_firewall',
  '/network/firewall-rule': 'neutron_firewall',
  '/network/firewall-policy-admin': 'neutron_firewall',
  '/network/firewall-rule-admin': 'neutron_firewall',
  '/network/firewall-port': 'neutron_firewall',
  '/network/certificate-container': 'barbican',
  '/network/certificate-secret': 'barbican',
  '/network/ipsec-site-connection': 'neutron_vpn',
  '/network/ipsec-site-connection-admin': 'neutron_vpn',
  '/network/dns': 'designate',
  '/share': 'manilav2',
  '/key-manager': 'barbican',
  '/heat': 'heat',
  '/database': 'trove',
  '/messaging': 'zaqar',
  '/container-service': 'zun',
  '/container-infra': 'magnum',
  '/compute/baremetal-node-admin': 'ironic',
  '/storage/volume-admin': 'cinder',
  '/storage/backup-admin': 'cinder',
  '/storage/backup-schedule-admin': 'cinder',
  '/storage/snapshot-admin': 'cinder',
  '/storage/volume-type-admin': 'cinder',
  '/storage/storage-admin': 'cinder',
  '/network/qos-policy-admin': 'neutron_qos',
  '/network/load-balancers-admin': 'octavia',
  '/network/vpn-admin': 'neutron_vpn',
  '/network/firewall-admin': 'neutron_firewall',
  '/network/dns-admin': 'designate',
  '/network/network-log-admin': 'neutron-ext:logging',
  '/network/port-mirroring': 'neutron-ext:taas',
  '/network/port-mirroring-admin': 'neutron-ext:taas',
  '/ha': 'masakari',
  '/optimization': 'watcher',
  // No entry for /management/request(-admin): Skyline's login payload lists only the services in its
  // service_mapping, never Adjutant (type admin-logic). Those pages show "Request service is not available"
  // themselves when /adjutant-api does not answer (docs/ADJUTANT.md).
};

/** Endpoint a path depends on, or null (longest matching key wins) */
export const getRequiredEndpoint = (pathname = '') => {
  let best = null;
  Object.keys(MENU_ENDPOINTS).forEach((key) => {
    if ((pathname === key || pathname.startsWith(`${key}/`)) && (!best || key.length > best.length)) best = key;
  });
  return best ? MENU_ENDPOINTS[best] : null;
};

/** Drops menu entries whose service is not in the catalog; empty groups disappear (legacy checkEndpoint) */
export const filterMenuByEndpoints = (menu, hasEndpoint) =>
  menu
    .map((item) => {
      if (item.children) {
        const children = filterMenuByEndpoints(item.children, hasEndpoint);
        return children.length ? { ...item, children } : null;
      }
      const endpoint = getRequiredEndpoint(item.path || item.key);
      return !endpoint || hasEndpoint(endpoint) ? item : null;
    })
    .filter(Boolean);

/**
 * Pages whose URL does not start with the path of the menu entry they belong to (legacy route tree:
 * they are children of that entry). Used only to pick the highlighted menu item.
 */
export const MENU_ALIASES = {
  '/compute/ironic-instance': '/compute/instance',
  '/network/firewall-policy': '/network/firewall',
  '/network/firewall-rule': '/network/firewall',
  '/network/certificate-container': '/network/certificate',
  '/network/certificate-secret': '/network/certificate',
  '/configuration-admin/neutron': '/configuration-admin/info',
};

const matchesPath = (pathname, path) => !!path && (pathname === path || pathname.startsWith(`${path}/`));

const resolveAlias = (pathname) => {
  let best = null;
  Object.keys(MENU_ALIASES).forEach((key) => {
    if (matchesPath(pathname, key) && (!best || key.length > best.length)) best = key;
  });
  return best ? MENU_ALIASES[best] : pathname;
};

/**
 * Menu entry of a URL (legacy Menu getSelectedKeys/getFirstLevelKeys): the leaf whose path is the longest
 * prefix of the URL, so detail/create pages highlight their list, and the top-level group that holds it.
 * Returns { selectedKey, openKey } with null when nothing matches.
 */
export const findMenuSelection = (menu = [], pathname = '') => {
  const target = resolveAlias(pathname);
  let best = null;
  menu.forEach((item) => {
    const leaves = item.children ? item.children.map((child) => [child, item.key]) : [[item, null]];
    leaves.forEach(([leaf, parentKey]) => {
      const path = leaf.path || leaf.key;
      if (matchesPath(target, path) && (!best || path.length > best.path.length)) {
        best = { path, selectedKey: leaf.path || leaf.key, openKey: parentKey };
      }
    });
  });
  return best ? { selectedKey: best.selectedKey, openKey: best.openKey } : { selectedKey: null, openKey: null };
};

/** First page of a menu entry: a group opens its first child (legacy GlobalNav getFirstLevelNavItemLink) */
export const firstMenuPath = (item = {}) => (item.children?.length ? item.children[0].path : item.path || item.key);

/**
 * Service list search (legacy GlobalNav Right getNavItemsBySearch): a group whose name matches keeps all of
 * its pages, otherwise only the pages whose name matches. A page without a group is matched by its name.
 */
export const filterMenuBySearch = (menu = [], search = '') => {
  const words = String(search || '')
    .toLowerCase()
    .trim();
  if (!words) return menu;
  const hit = (label) =>
    String(label || '')
      .toLowerCase()
      .includes(words);
  return menu.reduce((acc, item) => {
    if (hit(item.label)) acc.push(item);
    else if (item.children) {
      const children = item.children.filter((child) => hit(child.label));
      if (children.length) acc.push({ ...item, children });
    }
    return acc;
  }, []);
};
