import React from 'react';
import { keystoneApi } from '@/api/identity/keystone';
import { nameColumn, textColumn } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import {
  detailPath,
  enabledColumn,
  domainColumn,
  yesNoFilterOptions,
  IdNameLink,
  listDomains,
  listRoles,
  listAllProjects,
  safeList,
} from '../common';

/* ------------------------------ Data ------------------------------ */

/** legacy UserStore.updateUser */
export const updateUser = (user, projectAssigns, systemAssigns, roles, projects, domains) => {
  const defaultProject = user.default_project_id
    ? projects.find((p) => p.id === user.default_project_id)?.name
    : undefined;
  const projectMap = {};
  projectAssigns.forEach((ra) => {
    const projectId = ra?.scope?.project?.id;
    const roleId = ra?.role?.id;
    if (ra?.user?.id === user.id && roleId && projectId) {
      const roleItem = roles.find((it) => it.id === roleId);
      if (!projectMap[projectId]) {
        projectMap[projectId] = {
          project: projects.find((it) => it.id === projectId) || { id: projectId },
          roles: [roleItem],
        };
      } else {
        projectMap[projectId].roles = [...projectMap[projectId].roles, roleItem];
      }
    }
  });
  const systemRoles = [];
  systemAssigns.forEach((ra) => {
    if (ra?.user?.id === user.id && ra?.role?.id) {
      const roleItem = roles.find((it) => it.id === ra.role.id);
      if (roleItem) systemRoles.push(roleItem);
    }
  });
  const domain = domains.find((it) => it.id === user.domain_id);
  return {
    ...user,
    defaultProject,
    projects: projectMap,
    projectCount: Object.keys(projectMap).length,
    domain,
    domainName: domain?.name || user.domain_id,
    systemRoles,
  };
};

/** legacy UserStore list + listDidFetch */
const fetchUsers = async ({
  groupId,
  domainId,
  projectId,
  roleId,
  withProjectRole = false,
  withSystemRole = true,
  withDefaultProject = true,
} = {}) => {
  const items = groupId
    ? (await keystoneApi.listGroupUsers(groupId))?.users || []
    : (await keystoneApi.listUsers(domainId ? { domain_id: domainId } : undefined))?.users || [];
  if (!items.length) return items;
  const withRole = withProjectRole || withSystemRole;
  const params = {};
  if (roleId) params['role.id'] = roleId;
  if (projectId) params['scope.project.id'] = projectId;
  const [assigns, systemAssigns, roles, projects, domains] = await Promise.all([
    withProjectRole ? safeList(keystoneApi.listRoleAssignments(params), 'role_assignments') : [],
    withSystemRole ? safeList(keystoneApi.listRoleAssignments({ 'scope.system': 'all' }), 'role_assignments') : [],
    withRole ? listRoles() : [],
    withProjectRole || withDefaultProject ? listAllProjects() : [],
    listDomains(),
  ]);
  const newItems = items.map((u) => updateUser(u, assigns, systemAssigns, roles, projects, domains));
  if (projectId) return newItems.filter((it) => !!it.projectCount);
  if (roleId) {
    return newItems.filter((it) => it.projectCount || it.systemRoles.find((r) => r.id === roleId));
  }
  return newItems;
};

/** legacy detailDidFetch */
export const fetchUserDetail = async (id) => {
  const res = await keystoneApi.getUser(id);
  const user = { id, ...(res?.user || {}) };
  const [systemAssigns, roles, domains, defaultProject] = await Promise.all([
    safeList(keystoneApi.listRoleAssignments({ 'user.id': id, 'scope.system': 'all' }), 'role_assignments'),
    listRoles(),
    listDomains(),
    user.default_project_id
      ? keystoneApi
          .getProject(user.default_project_id)
          .then((r) => r?.project)
          .catch(() => null)
      : null,
  ]);
  return updateUser(user, [], systemAssigns, roles, defaultProject ? [defaultProject] : [], domains);
};

/* ------------------------------ Columns ------------------------------ */

/** mode: 'list' | 'group' | 'domain' | 'project' | 'role' (legacy getColumns variants) */
const userColumns = ({ mode = 'list' } = {}) => {
  const hide =
    {
      list: ['projectRoles', 'projects'],
      group: ['projectRoles', 'projects'],
      domain: ['domainName', 'projects', 'projectRoles'],
      role: ['projectRoles'],
      project: ['projects'],
    }[mode] || [];
  return [
    nameColumn({ title: t('User ID/Name'), linkTo: (r) => detailPath.user(r.id) }),
    textColumn(t('Real Name'), 'real_name'),
    {
      title: t('Default Project ID/Name'),
      dataIndex: 'defaultProject',
      key: 'defaultProject',
      render: (v, r) =>
        r.default_project_id ? (
          <IdNameLink id={r.default_project_id} name={v} to={detailPath.project(r.default_project_id)} />
        ) : (
          '-'
        ),
    },
    {
      title: t('Roles'),
      dataIndex: 'projectRoles',
      key: 'projectRoles',
      render: (_, r) => {
        const roles = Object.values(r.projects || {}).flatMap((it) => (it?.roles || []).filter(Boolean));
        return roles.length ? roles.map((role, i) => <div key={`${role.id}-${i}`}>{role.name}</div>) : '-';
      },
    },
    {
      title: t('Project Scope'),
      dataIndex: 'projects',
      key: 'projects',
      render: (value) => {
        const list = Object.values(value || {});
        if (!list.length) return '-';
        return list.map(({ project }) => (
          <div key={project.id} style={{ marginBottom: 4 }}>
            <IdNameLink id={project.id} name={project.name} to={detailPath.project(project.id)} />
          </div>
        ));
      },
    },
    domainColumn(),
    {
      title: t('System Roles'),
      dataIndex: 'systemRoles',
      key: 'systemRoles',
      render: (value) => ((value || []).length ? value.map((it) => <div key={it.id}>{it.name}</div>) : '-'),
    },
    textColumn(t('Email'), 'email'),
    textColumn(t('Phone'), 'phone'),
    enabledColumn(),
  ].filter((c) => !hide.includes(c.dataIndex));
};

const userFilters = ({ inDomain } = {}) => [
  { name: 'name', label: t('User Name') },
  { name: 'real_name', label: t('Real Name') },
  { name: 'enabled', label: t('Enabled'), options: yesNoFilterOptions() },
  ...(inDomain ? [] : [{ name: 'domainName', label: t('Domain Name') }]),
];

/**
 * Props for a ResourcePage that lists users: `scope` narrows the fetch, `mode` picks the columns and
 * `filters` the search fields.
 */
export const userTable = ({ mode, scope, filters } = {}) => ({
  fetch: () => fetchUsers(scope),
  columns: () => userColumns({ mode }),
  filterParams: userFilters(filters),
});
