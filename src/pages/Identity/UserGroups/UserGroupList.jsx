import React from 'react';
import { keystoneApi } from '@/api/identity/keystone';
import ResourcePage, { deleteAction } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import {
  listDomains,
  listAllUsers,
  withDomainName,
  safeList,
  domainFormItems,
  nameInDomainRule,
  withPagePolicy,
} from '../common';
import { groupTable } from '../resources/groups';

/* ------------------------------ Actions ------------------------------ */

const groupNameRule = (getDomainId, selfId) => ({
  validator: async (_, value) => {
    if (!value) return;
    const domainId = getDomainId();
    if (!domainId) return;
    const groups = await safeList(keystoneApi.listGroups(), 'groups');
    if (groups.find((g) => g.name === value && g.domain_id === domainId && g.id !== selfId)) {
      throw new Error(t('Invalid: User Group names in the domain can not be repeated'));
    }
  },
});

export const createGroupAction = () => ({
  id: 'user-group-create',
  type: 'modal',
  aliasPolicy: 'keystone:identity:create_group',
  title: t('Create User Group'),
  getDefaultValues: () => ({ domain_id: 'default' }),
  getFormItems: async () => [
    {
      name: 'name',
      label: t('User Group Name'),
      type: 'input',
      placeholder: t('Please input name'),
      required: true,
      tip: t('User Groups name can not be duplicated'),
      rules: [{ max: 30 }, nameInDomainRule((getDomain) => groupNameRule(getDomain))],
    },
    ...(await domainFormItems()),
    { name: 'description', label: t('Description'), type: 'textarea' },
  ],
  onSubmit: ({ showAllDomains, ...values }) => keystoneApi.createGroup(values),
});

export const editGroupAction = () => ({
  id: 'user-group-edit',
  type: 'modal',
  aliasPolicy: 'keystone:identity:update_group',
  title: t('Edit'),
  getDefaultValues: (item) => ({ name: item.name, description: item.description }),
  getFormItems: (item) => [
    {
      name: 'name',
      label: t('User Group Name'),
      type: 'input',
      placeholder: t('Please input name'),
      required: true,
      tip: t('User Groups name can not be duplicated'),
      rules: [groupNameRule(() => item.domain_id, item.id)],
    },
    { name: 'description', label: t('Description'), type: 'textarea' },
  ],
  onSubmit: ({ name, description }, item) => keystoneApi.updateGroup(item.id, { name, description }),
});

/** legacy UserGroup/actions/ManageUser */
export const manageGroupUsersAction = () => {
  const current = {};
  return {
    id: 'manage-user',
    type: 'modal',
    aliasPolicy: [
      'keystone:identity:list_users_in_group',
      'keystone:identity:list_users_in_group',
      'keystone:identity:add_user_to_group',
    ],
    title: t('Manage User'),
    width: 760,
    getDefaultValues: async (item) => {
      const users = await safeList(keystoneApi.listGroupUsers(item.id), 'users');
      current[item.id] = users.map((u) => u.id);
      return { name: item.name, domain: item.domainName, select_user: current[item.id] };
    },
    getFormItems: async () => {
      const [users, domains] = await Promise.all([listAllUsers(), listDomains()]);
      const options = withDomainName(users, domains).map((u) => ({
        value: u.id,
        label: `${u.name} (${u.domainName})`,
      }));
      return [
        { name: 'name', label: t('Name'), type: 'label' },
        { name: 'domain', label: t('Domain'), type: 'label' },
        { name: 'select_user', label: t('User'), type: 'select', mode: 'multiple', options },
      ];
    },
    onSubmit: async ({ select_user: newUsers = [] }, item) => {
      const oldUsers = current[item.id] || [];
      const reqs = [];
      oldUsers.forEach((uid) => {
        if (!newUsers.includes(uid)) reqs.push(keystoneApi.removeUserFromGroup(item.id, uid));
      });
      newUsers.forEach((uid) => {
        if (!oldUsers.includes(uid)) reqs.push(keystoneApi.addUserToGroup(item.id, uid));
      });
      return Promise.all(reqs);
    },
  };
};

export const deleteGroupAction = () => ({
  ...deleteAction({ name: t('User Group'), onDelete: (it) => keystoneApi.deleteGroup(it.id) }),
  aliasPolicy: 'keystone:identity:delete_group',
  title: t('Delete User Group'),
  actionName: t('delete user group'),
});

export const groupRowActions = () => ({
  firstAction: editGroupAction(),
  moreActions: [{ action: manageGroupUsersAction() }, { action: deleteGroupAction() }],
});

/* ------------------------------ Page ------------------------------ */

export default function UserGroupList() {
  return (
    <ResourcePage
      aliasPolicy="keystone:identity:list_groups"
      title={t('User Groups')}
      breadcrumb={[t('Identity'), t('User Groups')]}
      description={t('Group users together and grant project roles to the whole group.')}
      {...groupTable({ mode: 'list' })}
      fetch={withPagePolicy({ aliasPolicy: 'keystone:identity:list_groups' }, groupTable().fetch)}
      searchFields={['name', 'id', 'description', 'domainName']}
      primaryActions={[createGroupAction()]}
      batchActions={[deleteGroupAction()]}
      rowActions={groupRowActions()}
    />
  );
}
