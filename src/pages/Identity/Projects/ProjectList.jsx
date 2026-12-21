import React from 'react';
import { Input, message } from 'antd';
import { keystoneApi } from '@/api/identity/keystone';
import ResourcePage, { deleteAction } from '@/components/ResourcePage';
import { invalidateProjectMap } from '@/hooks/useProjectMap';
import { t } from '@/core/i18n';
import {
  statusTypes,
  MemberRoleSelector,
  TagsExtra,
  tagsRule,
  nameRegexWithoutChinese,
  listDomains,
  listRoles,
  listAllUsers,
  listAllGroups,
  withDomainName,
  safeList,
  applyRoleDiff,
  domainFormItems,
  nameInDomainRule,
  withPagePolicy,
} from '../common';
import { manageQuotaAction } from './quota';
import { projectTable } from '../resources/projects';

/* ------------------------------ Actions ------------------------------ */

const projectNameRule = (getDomainId, selfId) => ({
  validator: async (_, value) => {
    if (!value) return;
    if (!selfId && !nameRegexWithoutChinese.test(value)) {
      throw new Error(t('Invalid: Project name can not be chinese'));
    }
    const domainId = getDomainId();
    if (!domainId) return;
    const projects = await safeList(keystoneApi.listProjects(), 'projects');
    if (projects.find((p) => p.name === value && p.domain_id === domainId && p.id !== selfId)) {
      throw new Error(t('Invalid: Project names in the domain can not be repeated'));
    }
  },
});

export const createProjectAction = () => ({
  id: 'project-create',
  type: 'modal',
  aliasPolicy: [
    'keystone:identity:create_project',
    'keystone:identity:update_project_tags',
    'keystone:identity:list_domains',
    'keystone:identity:list_roles',
    'keystone:identity:list_users',
  ],
  title: t('Create Project'),
  getDefaultValues: () => ({ domain_id: 'default', enabled: true, tags: [] }),
  getFormItems: async () => {
    const domainItems = await domainFormItems();
    return [
      {
        name: 'name',
        label: t('Name'),
        type: 'input',
        required: true,
        placeholder: t('Please input name'),
        tip: t('Project name can not be duplicated'),
        dependencies: ['domain_id'],
        // legacy Create: maxLength 30
        rules: [{ max: 30 }, nameInDomainRule((getDomain) => projectNameRule(getDomain))],
        render: () => <Input maxLength={30} placeholder={t('Please input name')} />,
      },
      ...domainItems,
      {
        name: 'enabled',
        label: t('Status'),
        type: 'radio',
        required: true,
        options: statusTypes(),
        tip: t(
          'Disabling the project will have a negative impact. If the users associated with the project are only assigned to the project, they will not be able to log in'
        ),
      },
      { name: 'description', label: t('Description'), type: 'textarea' },
      { name: 'tags', label: t('Tags'), type: 'tags', rules: [tagsRule()], extra: <TagsExtra /> },
    ];
  },
  onSubmit: async ({ tags, showAllDomains, ...projectData }) => {
    const result = await keystoneApi.createProject(projectData);
    invalidateProjectMap();
    if (tags && tags.length && result?.project?.id) {
      try {
        await keystoneApi.updateProjectTags(result.project.id, tags);
      } catch {
        message.warning(
          `${t('Project created successfully, but failed to add tags')} ${t(
            'You can modify the tags later using the Modify Tags action.'
          )}`
        );
      }
    }
    return result;
  },
});

export const editProjectAction = () => ({
  id: 'project-edit',
  type: 'modal',
  aliasPolicy: 'keystone:identity:update_project',
  title: t('Edit'),
  getDefaultValues: (item) => ({ name: item.name, description: item.description, enabled: item.enabled }),
  getFormItems: (item) => [
    {
      name: 'name',
      label: t('Name'),
      type: 'input',
      required: true,
      tip: t('Project name can not be duplicated'),
      rules: [projectNameRule(() => item.domain_id, item.id)],
    },
    { name: 'description', label: t('Description'), type: 'textarea' },
  ],
  onSubmit: async ({ name, description }, item) => {
    const res = await keystoneApi.updateProject(item.id, { description, name });
    invalidateProjectMap();
    return res;
  },
});

export const deleteProjectAction = () => ({
  ...deleteAction({
    name: t('Project'),
    onDelete: async (it) => {
      try {
        await keystoneApi.deleteProject(it.id);
        invalidateProjectMap();
      } catch (err) {
        const msg = err?.response?.data?.error?.message || '';
        if (/^Resource(.*?)exists$/.test(msg)) {
          throw new Error(t('There are resources under the project and cannot be deleted.'));
        }
        throw err;
      }
    },
  }),
  aliasPolicy: 'keystone:identity:delete_project',
  title: t('Delete Project'),
  actionName: t('delete project'),
  description: t('Before deleting the project, it is recommended to clean up the resources under the project.'),
});

export const enableProjectAction = () => ({
  id: 'Enable',
  type: 'confirm',
  aliasPolicy: 'keystone:identity:update_project',
  title: t('Enable Project'),
  actionName: t('Enable Project'),
  allowed: (item) => item.enabled !== true,
  onSubmit: (item) => keystoneApi.updateProject(item.id, { enabled: true }),
});

export const disableProjectAction = () => ({
  id: 'Disable',
  type: 'confirm',
  aliasPolicy: 'keystone:identity:update_project',
  title: t('Disable Project'),
  actionName: t('Disable Project'),
  isDanger: true,
  allowed: (item) => item.enabled !== false,
  description: t(
    'Disabling the project will have negative effect, and users associated with the project will not be able to login if they are only assigned to the project'
  ),
  onSubmit: (item) => keystoneApi.updateProject(item.id, { enabled: false }),
});

const initRoleMap = (map = {}) =>
  Object.keys(map).reduce((acc, id) => {
    acc[id] = (map[id] || []).filter(Boolean).map((r) => r.id);
    return acc;
  }, {});

export const manageProjectUserAction = () => ({
  id: 'management-user',
  type: 'modal',
  aliasPolicy: ['keystone:identity:create_grant', 'keystone:identity:revoke_grant'],
  title: t('Manage User'),
  width: 900,
  getDefaultValues: (item) => ({ name: item.name, domain: item.domainName, userRoles: initRoleMap(item.users) }),
  getFormItems: async (item) => {
    const [users, roles, domains] = await Promise.all([listAllUsers(), listRoles(), listDomains()]);
    const members = withDomainName(users, domains);
    return [
      { name: 'name', label: t('Name'), type: 'label' },
      { name: 'domain', label: t('Domain'), type: 'label' },
      {
        name: 'userRoles',
        label: t('User'),
        render: () => (
          <MemberRoleSelector
            members={members}
            roles={roles}
            memberTitle={t('User ID/Name')}
            defaultRolesFor={(id) =>
              item.users?.[id] ? item.users[id].filter(Boolean).map((r) => r.id) : roles[0] ? [roles[0].id] : []
            }
          />
        ),
      },
    ];
  },
  onSubmit: ({ userRoles = {} }, item) =>
    applyRoleDiff(
      initRoleMap(item.users),
      userRoles,
      (userId, roleId) => keystoneApi.assignProjectUserRole(item.id, userId, roleId),
      (userId, roleId) => keystoneApi.removeProjectUserRole(item.id, userId, roleId)
    ),
});

export const manageProjectGroupAction = () => ({
  id: 'manage-group-group',
  type: 'modal',
  aliasPolicy: ['keystone:identity:create_grant', 'keystone:identity:revoke_grant'],
  title: t('Manage User Group'),
  width: 900,
  getDefaultValues: (item) => ({ name: item.name, domain: item.domainName, groupRoles: initRoleMap(item.groups) }),
  getFormItems: async (item) => {
    const [groups, roles, domains] = await Promise.all([listAllGroups(), listRoles(), listDomains()]);
    const members = withDomainName(groups, domains);
    return [
      { name: 'name', label: t('Name'), type: 'label' },
      { name: 'domain', label: t('Domain'), type: 'label' },
      {
        name: 'groupRoles',
        label: t('User Group'),
        rules: [
          {
            validator: (_, value) =>
              Object.keys(value || {}).find((gid) => !(value[gid] || []).length)
                ? Promise.reject(new Error(t('Please set at least one role!')))
                : Promise.resolve(),
          },
        ],
        render: () => (
          <MemberRoleSelector
            members={members}
            roles={roles}
            memberTitle={t('User Group ID/Name')}
            defaultRolesFor={(id) =>
              item.groups?.[id] ? item.groups[id].filter(Boolean).map((r) => r.id) : roles[0] ? [roles[0].id] : []
            }
          />
        ),
      },
    ];
  },
  onSubmit: ({ groupRoles = {} }, item) =>
    applyRoleDiff(
      initRoleMap(item.groups),
      groupRoles,
      (groupId, roleId) => keystoneApi.assignProjectGroupRole(item.id, groupId, roleId),
      (groupId, roleId) => keystoneApi.removeProjectGroupRole(item.id, groupId, roleId)
    ),
});

export const modifyProjectTagsAction = () => ({
  id: 'modify-project-tags',
  type: 'modal',
  aliasPolicy: 'keystone:identity:update_project_tags',
  title: t('Modify Project Tags'),
  buttonText: t('Modify Project Tags'),
  getDefaultValues: (item) => ({ tags: item.tags || [] }),
  formItems: [{ name: 'tags', label: t('Tags'), type: 'tags', rules: [tagsRule()], extra: <TagsExtra /> }],
  onSubmit: ({ tags = [] }, item) => keystoneApi.updateProjectTags(item.id, tags),
});

export const projectRowActions = () => ({
  firstAction: editProjectAction(),
  moreActions: [
    { action: deleteProjectAction() },
    { action: manageQuotaAction() },
    { action: manageProjectUserAction() },
    { action: manageProjectGroupAction() },
    { action: enableProjectAction() },
    { action: disableProjectAction() },
    { action: modifyProjectTagsAction() },
  ],
});

/* ------------------------------ Page ------------------------------ */

export default function ProjectList() {
  return (
    <ResourcePage
      aliasPolicy="keystone:identity:list_projects"
      title={t('Projects')}
      breadcrumb={[t('Identity'), t('Projects')]}
      description={t('Manage Keystone tenant projects and resource isolation domains.')}
      {...projectTable({ mode: 'list' })}
      fetch={withPagePolicy({ aliasPolicy: 'keystone:identity:list_projects' }, projectTable().fetch)}
      searchFields={['name', 'id', 'description', 'domainName']}
      primaryActions={[createProjectAction()]}
      batchActions={[deleteProjectAction()]}
      rowActions={projectRowActions()}
    />
  );
}
