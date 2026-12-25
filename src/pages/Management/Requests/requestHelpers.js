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

/** One row of the admin approval table from an Adjutant task (GET /v1/tasks) */
export function requestRow(task = {}) {
  const data = taskData(task);
  const user = task.keystone_user || {};
  const isQuota = task.task_type === 'update_quota';
  return {
    key: task.uuid,
    uuid: task.uuid,
    type: task.task_type,
    status: taskStatus(task),
    summary: isQuota ? data.size || '' : data.project_name || '',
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
