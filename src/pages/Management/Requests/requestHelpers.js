/**
 * Pure helpers of the request pages (Adjutant, docs/ADJUTANT.md); kept free of React for the tests.
 */
import { taskData, taskStatus } from '@/api/console/adjutant';

/** Readable labels of the quota keys Adjutant manages (adjutant/adjutant.yaml.tmpl) */
export const QUOTA_LABELS = {
  nova: {
    instances: 'Instances',
    cores: 'vCPUs',
    ram: 'Memory (MiB)',
    key_pairs: 'Key Pairs',
    metadata_items: 'Metadata Items',
    injected_files: 'Injected Files',
    injected_file_content_bytes: 'Injected File Content (Bytes)',
    server_groups: 'Server Groups',
    server_group_members: 'Server Group Members',
  },
  cinder: {
    volumes: 'Volumes',
    gigabytes: 'Volume Capacity (GiB)',
    snapshots: 'Volume Snapshots',
    backups: 'Backups',
    backup_gigabytes: 'Backup Capacity (GiB)',
  },
  neutron: {
    network: 'Networks',
    subnet: 'Subnets',
    port: 'Ports',
    router: 'Routers',
    floatingip: 'Floating IPs',
    security_group: 'Security Groups',
    security_group_rule: 'Security Group Rules',
  },
};

export const SERVICE_LABELS = { nova: 'Compute', cinder: 'Storage', neutron: 'Network', octavia: 'Load Balancer' };

/**
 * Rows of the quota table of one region: every key of the sizes (so the columns line up), with the current quota
 * and usage when Adjutant returned them.
 * @param region one entry of GET /v1/openstack/quotas `regions`
 * @param sizes  `quota_sizes` of the same answer ({small: {nova: {...}}, ...})
 * @param order  `quota_size_order`
 */
export function quotaRows(region = {}, sizes = {}, order = []) {
  const services = new Set();
  order.forEach((s) => Object.keys(sizes[s] || {}).forEach((svc) => services.add(svc)));
  Object.keys(region.current_quota || {}).forEach((svc) => services.add(svc));
  const rows = [];
  [...services].forEach((svc) => {
    const keys = new Set();
    order.forEach((s) => Object.keys(sizes[s]?.[svc] || {}).forEach((k) => keys.add(k)));
    [...keys].forEach((key) => {
      const row = {
        key: `${svc}.${key}`,
        service: svc,
        resource: key,
        current: region.current_quota?.[svc]?.[key],
        usage: region.current_usage?.[svc]?.[key],
      };
      order.forEach((s) => {
        row[`size:${s}`] = sizes[s]?.[svc]?.[key];
      });
      rows.push(row);
    });
  });
  return rows;
}

/** Task types that change a project's quota: a size (Adjutant) or custom values (plugin skyline_adjutant) */
export const QUOTA_TASK_TYPES = ['update_quota', 'request_custom_quota'];

/**
 * The changes of a custom quota request, one entry per resource.
 * @param quota    {service: {resource: newValue}}
 * @param previous {region: {service: {resource: oldValue}}} as stored by the plugin; the first region is shown
 */
export function quotaChanges(quota = {}, previous = {}) {
  const before = Object.values(previous || {})[0] || {};
  const changes = [];
  Object.entries(quota || {}).forEach(([service, values]) => {
    Object.entries(values || {}).forEach(([resource, to]) => {
      changes.push({ key: `${service}.${resource}`, service, resource, from: before[service]?.[resource], to });
    });
  });
  return changes;
}

/**
 * Body `quota` of a custom request from the values typed in the quota table: only the rows whose value differs
 * from the current quota.
 * @param values {"nova.cores": 40, ...}
 * @param rows   rows of quotaRows()
 */
export function customQuotaPayload(values = {}, rows = []) {
  const quota = {};
  rows.forEach((row) => {
    const value = values[row.key];
    if (value === undefined || value === null || value === '' || Number(value) === row.current) return;
    if (!quota[row.service]) quota[row.service] = {};
    quota[row.service][row.resource] = Number(value);
  });
  return quota;
}

/** One row of the admin approval table from an Adjutant task (GET /v1/tasks) */
export function requestRow(task = {}) {
  const data = taskData(task);
  const user = task.keystone_user || {};
  const isQuota = QUOTA_TASK_TYPES.includes(task.task_type);
  const isCustom = task.task_type === 'request_custom_quota';
  return {
    key: task.uuid,
    uuid: task.uuid,
    type: task.task_type,
    isQuota,
    status: taskStatus(task),
    summary: isQuota ? data.size || '' : data.project_name || '',
    changes: isCustom ? quotaChanges(data.quota, data.previous) : [],
    reason: isCustom ? data.reason || '' : '',
    regions: isQuota ? data.regions || [] : [],
    description: isQuota ? '' : data.description || '',
    requester: user.username || user.user_id || '',
    requesterProject: user.project_name || task.project_id || '',
    projectId: task.project_id || '',
    created: task.created_on,
    valid: (task.actions || []).every((a) => a.valid !== false),
    notes: [...(task.task_notes || []), ...Object.values(task.action_notes || {}).flat()],
  };
}

/** Whether the current roles may ask Adjutant for a quota change (Adjutant's mod_or_admin) */
export const canRequestQuota = (roles = []) =>
  roles.some((r) => ['admin', 'project_admin', 'project_mod'].includes(typeof r === 'string' ? r : r?.name));

export const STATUS_COLORS = { pending: 'gold', approved: 'blue', completed: 'green', cancelled: 'default' };
