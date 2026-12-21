import React from 'react';
import { useNavigate } from 'react-router-dom';
import { keystoneApi } from '@/api/identity/keystone';
import ResourcePage, { deleteAction } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { detailPath, listRoles, safeList, emailRule, withPagePolicy } from '../common';
import { PhoneInput, phoneNumberRule, normalizePhone } from '../phone';
import { passwordRule, confirmPasswordRule } from '@/components/form/rules';
import { userTable } from '../resources/users';

/* ------------------------------ Actions ------------------------------ */

export const userNameRule = (getDomainId, selfId) => ({
  validator: async (_, value) => {
    if (!value) return;
    const domainId = getDomainId();
    if (!domainId) return;
    const users = await safeList(keystoneApi.listUsers(), 'users');
    if (users.find((u) => u.name === value && u.domain_id === domainId && u.id !== selfId)) {
      throw new Error(t('Invalid: User names in the domain can not be repeated'));
    }
  },
});

export const editUserAction = () => ({
  id: 'user-edit',
  type: 'modal',
  aliasPolicy: 'keystone:identity:update_user',
  title: t('Edit User'),
  buttonText: t('Edit'),
  getDefaultValues: (item) => ({
    name: item.name,
    domainName: item.domain?.name || item.domainName || item.domain_id,
    email: item.email,
    // legacy Edit normalises the stored number to '+<code> <national>'
    phone: normalizePhone(item.phone),
    real_name: item.real_name,
    description: item.description,
  }),
  getFormItems: (item) => [
    {
      name: 'name',
      label: t('User Name'),
      type: 'input',
      required: true,
      placeholder: t('Please input user name'),
      tip: t('User name can not be duplicated'),
      rules: [userNameRule(() => item.domain_id, item.id)],
    },
    { name: 'email', label: t('Email'), type: 'input', required: true, rules: [emailRule()] },
    {
      name: 'phone',
      label: t('Phone'),
      required: true,
      rules: [phoneNumberRule()],
      render: () => <PhoneInput />,
    },
    { name: 'real_name', label: t('Real Name'), type: 'input', required: true },
    { name: 'domainName', label: t('Domain'), type: 'input', disabled: true },
    { name: 'description', label: t('Description'), type: 'textarea' },
  ],
  onSubmit: ({ email, phone, real_name, description, name }, item) =>
    keystoneApi.updateUser(item.id, { email, phone, real_name, description, name }),
});

/** legacy SystemRole: only "admin" / "reader" are system roles */
export const systemRoleAction = () => ({
  id: 'edit-system-permission',
  type: 'modal',
  aliasPolicy: 'keystone:identity:list_roles',
  title: t('Edit System Permission'),
  getDefaultValues: (item) => {
    const role = (item.systemRoles || [])[0]?.id;
    return role ? { name: item.name, role } : { name: item.name };
  },
  getFormItems: async () => {
    const roles = (await listRoles()).filter((r) => r.name === 'admin' || r.name === 'reader');
    return [
      { name: 'name', label: t('User'), type: 'label' },
      { name: 'role', label: t('Role'), type: 'select', options: roles.map((r) => ({ label: r.name, value: r.id })) },
    ];
  },
  onSubmit: async ({ role }, item) => {
    const oldRoles = item.systemRoles || [];
    const newRoles = role ? [role] : [];
    const oldIds = oldRoles.map((r) => r.id);
    const reqs = [];
    oldIds.forEach((roleId) => {
      if (!newRoles.includes(roleId)) reqs.push(keystoneApi.removeSystemUserRole(item.id, roleId));
    });
    newRoles.forEach((roleId) => {
      if (!oldIds.includes(roleId)) reqs.push(keystoneApi.assignSystemUserRole(item.id, roleId));
    });
    return Promise.all(reqs);
  },
});

export const userPasswordAction = () => ({
  id: 'update-user-password',
  type: 'modal',
  aliasPolicy: 'keystone:identity:update_user',
  title: t('Update User Password'),
  getDefaultValues: (item) => ({ name: item.name, password: '', confirmPassword: '' }),
  formItems: [
    { name: 'name', label: t('User'), type: 'label' },
    { name: 'password', label: t('New password'), type: 'password', required: true, rules: [passwordRule()] },
    {
      name: 'confirmPassword',
      label: t('Confirm new password'),
      type: 'password',
      required: true,
      rules: [confirmPasswordRule()],
    },
  ],
  onSubmit: ({ password }, item) => keystoneApi.updateUser(item.id, { password }),
});

export const deleteUserAction = () => ({
  ...deleteAction({ name: t('User'), onDelete: (it) => keystoneApi.deleteUser(it.id) }),
  aliasPolicy: 'keystone:identity:delete_user',
  title: t('Delete User'),
  actionName: t('delete user'),
});

export const enableUserAction = () => ({
  id: 'Enable',
  type: 'confirm',
  aliasPolicy: 'keystone:identity:update_user',
  title: t('Enable User'),
  actionName: t('Enable User'),
  allowed: (item) => item.enabled !== true,
  onSubmit: (item) => keystoneApi.updateUser(item.id, { enabled: true }),
});

export const disableUserAction = () => ({
  id: 'Disable',
  type: 'confirm',
  aliasPolicy: 'keystone:identity:update_user',
  title: t('Disable User'),
  actionName: t('Disable User'),
  isDanger: true,
  allowed: (item) => item.enabled !== false,
  confirmText: (items) =>
    t('Are you sure to disable user { name }? Disabled users are not allowed to login in ', {
      name: (items || []).map((it) => it.name).join(','),
    }),
  onSubmit: (item) => keystoneApi.updateUser(item.id, { enabled: false }),
});

/** legacy User/actions/SetDefaultProject: jumps to the user's projects tab */
export const gotoSetDefaultProjectAction = (navigate) => ({
  id: 'set-default-project',
  type: 'custom',
  title: t('Set Default Project'),
  onExecute: (item) => navigate(`${detailPath.user(item.id)}?tab=project`),
});

/** User detail > projects tab: legacy Project/actions/SetDefaultProject (row action) */
export const setDefaultProjectAction = (user, onDone) => ({
  id: 'set-default-project',
  type: 'modal',
  aliasPolicy: 'keystone:identity:update_user',
  title: t('Set Default Project'),
  allowed: (item) => user?.default_project_id !== item.id,
  getFormItems: (item) => [
    {
      name: 'hint',
      type: 'alert',
      message: t(
        'Are you sure set the project { project } as the default project? User login is automatically logged into the default project.',
        { project: item.name }
      ),
    },
  ],
  onSubmit: async (_values, item) => {
    const res = await keystoneApi.updateUser(user.id, { default_project_id: item.id });
    if (onDone) onDone();
    return res;
  },
});

/** User detail > projects tab: legacy RemoveDefaultProject (primary action) */
export const removeDefaultProjectAction = (user, onDone) => ({
  id: 'remove-default-project',
  type: 'confirm',
  aliasPolicy: 'keystone:identity:update_user',
  title: t('Remove Default Project'),
  actionName: t('Remove default project for user'),
  confirmText: t('Are you sure to remove the default project?'),
  onSubmit: async () => {
    const res = await keystoneApi.updateUser(user.id, { default_project_id: null });
    if (onDone) onDone();
    return res;
  },
});

export const userRowActions = (navigate) => ({
  firstAction: editUserAction(),
  moreActions: [
    { action: systemRoleAction() },
    { action: gotoSetDefaultProjectAction(navigate) },
    { action: userPasswordAction() },
    { action: deleteUserAction() },
    { action: enableUserAction() },
    { action: disableUserAction() },
  ],
});

/* ------------------------------ Page ------------------------------ */

export default function UserList() {
  const navigate = useNavigate();
  return (
    <ResourcePage
      aliasPolicy="keystone:identity:list_users"
      title={t('Users')}
      breadcrumb={[t('Identity'), t('Users')]}
      description={t('Manage user credentials and access authorization in OpenStack Keystone.')}
      {...userTable({ mode: 'list' })}
      fetch={withPagePolicy({ aliasPolicy: 'keystone:identity:list_users' }, userTable().fetch)}
      searchFields={['name', 'id', 'email', 'real_name', 'domainName']}
      primaryActions={[
        {
          id: 'user-create',
          type: 'custom',
          aliasPolicy: [
            'keystone:identity:create_user',
            'keystone:identity:update_user',
            'keystone:identity:list_roles',
          ],
          title: t('Create User'),
          onExecute: () => navigate('/identity/user-admin/create'),
        },
      ]}
      batchActions={[deleteUserAction()]}
      rowActions={userRowActions(navigate)}
    />
  );
}
