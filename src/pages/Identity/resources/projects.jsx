import React from 'react';
import { Divider } from 'antd';
import { Link } from 'react-router-dom';
import { keystoneApi } from '@/api/identity/keystone';
import { nameColumn } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import {
  detailPath,
  enabledColumn,
  descriptionColumn,
  domainColumn,
  yesNoFilterOptions,
  ProjectTags,
  RoleLinks,
  listDomains,
  listRoles,
  safeList,
} from '../common';

/* ------------------------------ Data ------------------------------ */

/** legacy ProjectStore.updateProject */
export const updateProject = (project, roleAssignments, roles, domains) => {
  const users = {};
  const groups = {};
  roleAssignments.forEach((ra) => {
    const projectId = ra?.scope?.project?.id;
    const userId = ra?.user?.id;
    const groupId = ra?.group?.id;
    const roleId = ra?.role?.id;
    const roleItem = roles.find((it) => it.id === roleId);
    if (projectId === project.id && roleId) {
      if (userId) users[userId] = [...(users[userId] || []), roleItem];
      if (groupId) groups[groupId] = [...(groups[groupId] || []), roleItem];
    }
  });
  const domain = domains.find((it) => it.id === project.domain_id);
  return {
    ...project,
    tags: project.tags || [],
    users,
    groups,
    userCount: Object.keys(users).length,
    groupCount: Object.keys(groups).length,
    domain,
    domainName: domain?.name || project.domain_id,
  };
};

/** legacy ProjectStore list + listDidFetch (userId / groupId / domainId scoped variants) */
const fetchProjects = async ({ userId, groupId, domainId, withRole = true } = {}) => {
  let items;
  if (userId) {
    items = (await keystoneApi.listUserProjects(userId))?.projects || [];
  } else {
    items = (await keystoneApi.listProjects(domainId ? { domain_id: domainId } : undefined))?.projects || [];
  }
  if (!items.length) return items;
  const params = {};
  if (groupId) params['group.id'] = groupId;
  const [assigns, roles, domains] = await Promise.all([
    withRole ? safeList(keystoneApi.listRoleAssignments(params), 'role_assignments') : [],
    withRole ? listRoles() : [],
    listDomains(),
  ]);
  const newItems = items.map((p) => updateProject(p, assigns, roles, domains));
  if (userId) {
    const userGroups = await safeList(keystoneApi.listUserGroups(userId), 'groups');
    const groupIds = userGroups.map((g) => g.id);
    return newItems.map((it) => {
      const currentUsers = it.users[userId] ? { [userId]: it.users[userId] } : {};
      const currentGroups = Object.keys(it.groups).reduce((acc, gid) => {
        if (groupIds.includes(gid)) acc[gid] = { roles: it.groups[gid], group: userGroups.find((g) => g.id === gid) };
        return acc;
      }, {});
      return {
        ...it,
        users: currentUsers,
        userCount: Object.keys(currentUsers).length,
        groups: currentGroups,
        groupCount: Object.keys(currentGroups).length,
      };
    });
  }
  if (groupId) return newItems.filter((it) => !!it.groupCount);
  return newItems;
};

/** legacy detailDidFetch */
export const fetchProjectDetail = async (id) => {
  const res = await keystoneApi.getProject(id);
  const project = { id, ...(res?.project || {}) };
  const [assigns, roles, domains] = await Promise.all([
    safeList(keystoneApi.listRoleAssignments({ 'scope.project.id': id }), 'role_assignments'),
    listRoles(),
    listDomains(),
  ]);
  return updateProject(project, assigns, roles, domains);
};

/* ------------------------------ Columns ------------------------------ */

/** legacy getUserProjectRole: [{ role, groups }] for the user detail page */
const getUserProjectRole = (record) => {
  const { users = {}, groups = {} } = record || {};
  const userRoleIds = [];
  const result = [];
  Object.keys(users).forEach((id) => {
    (users[id] || []).filter(Boolean).forEach((r) => {
      result.push({ role: r, groups: [] });
      userRoleIds.push(r.id);
    });
  });
  Object.keys(groups).forEach((gid) => {
    const { roles = [], group } = groups[gid] || {};
    roles
      .filter(Boolean)
      .filter((r) => !userRoleIds.includes(r.id))
      .forEach((r) => {
        const existing = result.find((it) => it.role.id === r.id);
        if (existing) existing.groups.push(group);
        else result.push({ role: r, groups: [group] });
      });
  });
  return result;
};

/**
 * mode: 'list' (project list), 'domain' (domain detail tab), 'user' (user detail tab), 'group' (user group detail tab)
 */
const projectColumns = ({ mode = 'list' } = {}) => {
  const cols = [nameColumn({ title: t('Project ID/Name'), linkTo: (r) => detailPath.project(r.id) })];
  if (mode === 'user') {
    cols.push({
      title: t('Role'),
      dataIndex: 'userProjectRole',
      key: 'userProjectRole',
      render: (_, record) => {
        const roles = getUserProjectRole(record);
        if (!roles.length) return '-';
        return (
          <div>
            {roles.map(({ role, groups }) => (
              <div key={role.id}>
                <Link to={detailPath.role(role.id)}>{role.name}</Link>
                {groups.length ? (
                  <>
                    {' '}
                    ({t('authorized by group ')}
                    {groups.filter(Boolean).map((g) => (
                      <Link key={g.id} to={detailPath.group(g.id)} style={{ marginRight: 8 }}>
                        {g.name}
                      </Link>
                    ))}
                    )
                  </>
                ) : null}
              </div>
            ))}
          </div>
        );
      },
    });
  }
  if (mode === 'group') {
    cols.push({
      title: t('Role'),
      dataIndex: 'groupProjectRole',
      key: 'groupProjectRole',
      render: (_, record) => <RoleLinks roles={Object.values(record.groups || {}).flat()} />,
    });
  }
  if (mode === 'list' || mode === 'domain') {
    cols.push({
      title: t('Member Num'),
      dataIndex: 'num',
      key: 'num',
      render: (_, r) => (
        <div style={{ whiteSpace: 'nowrap' }}>
          <span>
            {t('User Num: ')}
            {r.userCount}
          </span>
          <Divider type="vertical" />
          <span>
            {t('User Group Num: ')}
            {r.groupCount}
          </span>
        </div>
      ),
    });
  }
  if (mode !== 'domain') cols.push(domainColumn());
  cols.push(enabledColumn());
  cols.push({ title: t('Tags'), dataIndex: 'tags', key: 'tags', render: (tags) => <ProjectTags tags={tags} /> });
  cols.push(descriptionColumn());
  return cols;
};

const projectFilters = ({ inDomain } = {}) => [
  { name: 'name', label: t('Project Name') },
  { name: 'id', label: t('Project ID') },
  { name: 'enabled', label: t('Enabled'), options: yesNoFilterOptions() },
  ...(inDomain ? [] : [{ name: 'domainName', label: t('Domain Name') }]),
  { name: 'tags', label: t('Tags') },
];

/**
 * Props for a ResourcePage that lists projects: `scope` narrows the fetch, `mode` picks the columns and
 * `filters` the search fields.
 */
export const projectTable = ({ mode, scope, filters } = {}) => ({
  fetch: () => fetchProjects(scope),
  columns: () => projectColumns({ mode }),
  filterParams: projectFilters(filters),
});
