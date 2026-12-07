import React from 'react';
import { Link } from 'react-router-dom';
import { Select, Form } from 'antd';
import { neutronApi } from '@/api/neutron';
import { keystoneApi } from '@/api/keystone';
import { IdNameCell, deleteAction, nameColumn, timeColumn, yesNo } from '@/components/ResourcePage';
import { t } from '@/core/i18n';

export const LOG_EVENTS = ['ALL', 'ACCEPT', 'DROP'];
// form values of the `scope` field are the KEYS of SCOPES (sg/port/both/all)
export const SCOPES = { sg: 'security_group', port: 'port', both: 'both', all: 'all' };

/** form values of the `scope` field are the keys of SCOPES */
const SK = { sg: 'sg', port: 'port', both: 'both', all: 'all' };

const DEFAULT_RESOURCE_TYPE = 'security_group';

/* ---------------- payloads ---------------- */
export const validateScope = (values = {}) => {
  const { scope, resource_id, target_id } = values;
  if (!scope) return t('Please select a scope.');
  if ((scope === SK.sg || scope === SK.both) && !resource_id) return t('Please select a security group.');
  if ((scope === SK.port || scope === SK.both) && !target_id) return t('Please select a port.');
  return null;
};

export const buildCreatePayload = (values = {}) => {
  const { name, description, resource_type, event, enabled, project_id, scope, resource_id, target_id } = values;
  const payload = {
    name,
    resource_type: resource_type || DEFAULT_RESOURCE_TYPE,
    event,
    enabled,
    project_id,
  };
  if (description) payload.description = description;
  if (scope === SK.sg || scope === SK.both) payload.resource_id = resource_id;
  if (scope === SK.port || scope === SK.both) payload.target_id = target_id;
  return payload;
};

export const buildUpdatePayload = ({ name, description, enabled } = {}) => ({ name, description, enabled });

/* rison string escaping: "!" first, then "'" */
const risonEscape = (s) => String(s).replace(/!/g, '!!').replace(/'/g, "!'");

export const logDashboardUrl = (base, log) => {
  if (!base) return null;
  // KQL quoted string: backslash first, then the double quote
  const name = String(log?.name ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  const q = encodeURIComponent(risonEscape(`"${log?.id}" or "${name}"`));
  return `${String(base).replace(/\/+$/, '')}/app/discover#/?_g=(time:(from:now-1h,to:now))&_a=(query:(language:kuery,query:'${q}'))`;
};

/* ---------------- fetch ---------------- */
const safeList = async (p, key) => {
  try {
    return (await p)?.[key] || [];
  } catch {
    return [];
  }
};

const byId = (list) => Object.fromEntries(list.map((it) => [it.id, it]));

const decorate = (item, projects, sgs, ports) => ({
  ...item,
  project_name: projects[item.project_id]?.name || '',
  sg_name: sgs[item.resource_id]?.name || '',
  port_name: ports[item.target_id]?.name || '',
});

const loadLookups = async () => {
  const [projects, sgs, ports] = await Promise.all([
    safeList(keystoneApi.listProjects(), 'projects'),
    safeList(neutronApi.listSecurityGroups({ all_projects: true }), 'security_groups'),
    safeList(neutronApi.listPorts(), 'ports'),
  ]);
  return [byId(projects), byId(sgs), byId(ports)];
};

export const fetchNetworkLogs = async ({ params = {} } = {}) => {
  const [res, [projects, sgs, ports]] = await Promise.all([neutronApi.resources.logs.list(params), loadLookups()]);
  return (res?.logs || []).map((item) => decorate(item, projects, sgs, ports));
};

export const fetchNetworkLogDetail = async (id) => {
  const [res, [projects, sgs, ports]] = await Promise.all([neutronApi.resources.logs.show(id), loadLookups()]);
  const item = res?.log;
  return item ? decorate(item, projects, sgs, ports) : item;
};

/* ---------------- columns / filters ---------------- */
const link = (to, label) => <Link to={to}>{label}</Link>;

export const networkLogColumns = () => [
  nameColumn({ title: t('ID/Name'), linkTo: (r) => `/network/network-log-admin/detail/${r.id}` }),
  {
    title: t('Project ID/Name'),
    dataIndex: 'project_name',
    key: 'project_name',
    render: (v, r) => (r.project_id ? <IdNameCell id={r.project_id} name={v} bold={false} /> : '-'),
  },
  { title: t('Resource Type'), dataIndex: 'resource_type', key: 'resource_type', render: (v) => v || '-' },
  {
    title: t('Target'),
    key: 'target',
    render: (_, r) => {
      if (!r.resource_id && !r.target_id) return t('All security groups');
      return (
        <div>
          {r.resource_id ? (
            <div>
              {t('Security Group')}:{' '}
              {link(`/network/security-group-admin/detail/${r.resource_id}`, r.sg_name || r.resource_id)}
            </div>
          ) : null}
          {r.target_id ? (
            <div>
              {t('Port')}: {link(`/network/port-admin/detail/${r.target_id}`, r.port_name || r.target_id)}
            </div>
          ) : null}
        </div>
      );
    },
  },
  { title: t('Event'), dataIndex: 'event', key: 'event', render: (v) => v || '-' },
  { title: t('Enabled'), dataIndex: 'enabled', key: 'enabled', render: (v) => yesNo(v) },
  timeColumn(),
];

export const networkLogFilters = () => [
  { name: 'name', label: t('Name') },
  { name: 'event', label: t('Event'), options: LOG_EVENTS.map((key) => ({ key, label: key })) },
  {
    name: 'enabled',
    label: t('Enabled'),
    options: [
      { key: 'true', label: t('Yes') },
      { key: 'false', label: t('No') },
    ],
  },
];

/* ---------------- actions ---------------- */
/** A selected value that is not among the options loaded for the current project belongs to another project */
export const isStaleSelection = (value, optionValues) => Boolean(value) && !optionValues.includes(value);

/** Select whose options depend on the project chosen in the same form; drops a selection that is not in that project */
const ProjectScopedSelect = ({ form, load, placeholder, value, onChange }) => {
  const projectId = Form.useWatch('project_id', form);
  const [options, setOptions] = React.useState([]);
  const valueRef = React.useRef(value);
  valueRef.current = value;
  React.useEffect(() => {
    let cancelled = false;
    setOptions([]);
    if (!projectId) return undefined;
    load(projectId)
      .then((list) => {
        if (cancelled) return;
        const opts = list.map((it) => ({ value: it.id, label: it.name || it.id }));
        setOptions(opts);
        if (
          isStaleSelection(
            valueRef.current,
            opts.map((o) => o.value)
          )
        )
          onChange?.(undefined);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, load]);
  return (
    <Select
      showSearch
      allowClear
      placeholder={placeholder}
      options={options}
      value={value}
      onChange={onChange}
      filterOption={(input, opt) => (opt?.label ?? '').toLowerCase().includes(input.toLowerCase())}
    />
  );
};

// these reject on failure (no safeList) so ProjectScopedSelect never treats a failed load as "no options"
export const loadProjectSgs = (project_id) =>
  neutronApi.listSecurityGroups({ project_id }).then((r) => r?.security_groups || []);
export const loadProjectPorts = (project_id) => neutronApi.listPorts({ project_id }).then((r) => r?.ports || []);

const loadResourceTypes = async () => {
  try {
    const types = ((await neutronApi.listLoggableResources())?.loggable_resources || []).map((r) => r.type);
    return types.length ? types : [DEFAULT_RESOURCE_TYPE];
  } catch {
    return [DEFAULT_RESOURCE_TYPE];
  }
};

export const createNetworkLogAction = () => ({
  id: 'create-network-log',
  type: 'modal',
  policy: 'create_log',
  title: t('Create Network Log'),
  buttonText: t('Create'),
  getDefaultValues: () => ({ resource_type: DEFAULT_RESOURCE_TYPE, scope: SK.sg, event: 'ALL', enabled: true }),
  getFormItems: async () => {
    const [projects, types] = await Promise.all([
      safeList(keystoneApi.listProjects(), 'projects'),
      loadResourceTypes(),
    ]);
    return [
      { name: 'name', label: t('Name'), type: 'input', required: true },
      { name: 'description', label: t('Description'), type: 'textarea' },
      {
        name: 'project_id',
        label: t('Project'),
        type: 'select',
        required: true,
        placeholder: t('Select a project'),
        options: projects.map((p) => ({ value: p.id, label: p.name || p.id })),
      },
      {
        name: 'resource_type',
        label: t('Resource Type'),
        type: 'select',
        options: types.map((v) => ({ value: v, label: v })),
      },
      {
        name: 'scope',
        label: t('Scope'),
        type: 'radio',
        required: true,
        options: [
          { value: SK.sg, label: t('Security group') },
          { value: SK.port, label: t('Port') },
          { value: SK.both, label: t('Security group and port') },
          { value: SK.all, label: t('All security groups of the project') },
        ],
      },
      {
        name: 'resource_id',
        label: t('Security Group'),
        visible: (v) => v.scope === SK.sg || v.scope === SK.both,
        render: ({ form }) => (
          <ProjectScopedSelect form={form} load={loadProjectSgs} placeholder={t('Select a security group')} />
        ),
      },
      {
        name: 'target_id',
        label: t('Port'),
        visible: (v) => v.scope === SK.port || v.scope === SK.both,
        render: ({ form }) => (
          <ProjectScopedSelect form={form} load={loadProjectPorts} placeholder={t('Select a port')} />
        ),
      },
      {
        type: 'alert',
        name: 'all-scope-alert',
        alertType: 'warning',
        message: t(
          'This log object covers every security group of the project, current and future. It can produce a large volume of log lines.'
        ),
        visible: (v) => v.scope === SK.all,
      },
      {
        name: 'event',
        label: t('Event'),
        type: 'radio',
        options: LOG_EVENTS.map((v) => ({ value: v, label: v })),
      },
      { name: 'enabled', label: t('Enabled'), type: 'switch' },
    ];
  },
  onSubmit: (values) => {
    const err = validateScope(values);
    if (err) throw new Error(err);
    return neutronApi.resources.logs.create(buildCreatePayload(values));
  },
});

export const editNetworkLogAction = () => ({
  id: 'edit-network-log',
  type: 'modal',
  policy: 'update_log',
  title: t('Edit'),
  buttonText: t('Edit'),
  getDefaultValues: (item) => ({
    name: item.name,
    description: item.description,
    enabled: item.enabled,
  }),
  getFormItems: async () => [
    { name: 'name', label: t('Name'), type: 'input', required: true },
    { name: 'description', label: t('Description'), type: 'textarea' },
    { name: 'enabled', label: t('Enabled'), type: 'switch' },
  ],
  onSubmit: (values, item) => neutronApi.resources.logs.update(item.id, buildUpdatePayload(values)),
});

export const deleteNetworkLogAction = () => ({
  ...deleteAction({
    name: t('Network Log'),
    title: t('Delete Network Log'),
    onDelete: (it) => neutronApi.resources.logs.delete(it.id),
  }),
  policy: 'delete_log',
});

export const networkLogRowActions = () => ({
  firstAction: editNetworkLogAction(),
  moreActions: [{ action: deleteNetworkLogAction() }],
});
