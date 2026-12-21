import React from 'react';
import ResourceDetail from '@/components/ResourceDetail';
import ResourcePage from '@/components/ResourcePage';
import DetailCard from '@/components/DetailCard';
import { t } from '@/core/i18n';
import { RoleLinks } from '../common';
import { fetchRoleDetail, roleRowActions } from './RoleList';
import { userTable } from '../resources/users';
import { groupTable } from '../resources/groups';

export default function RoleDetail() {
  return (
    <ResourceDetail
      aliasPolicy={['keystone:identity:get_role', 'keystone:identity:list_role_assignments']}
      breadcrumb={[t('Identity'), { title: t('Roles'), path: '/identity/role-admin' }]}
      backPath="/identity/role-admin"
      fetch={fetchRoleDetail}
      info={(d) => [
        { label: t('ID'), value: d.id, copyable: true },
        { label: t('Role Name'), value: d.name },
        { label: t('Description'), value: d.description },
      ]}
      tabs={(d) => [
        {
          key: 'base',
          label: t('Base Info'),
          render: () => (
            <DetailCard
              title={t('Implied Roles')}
              column={1}
              items={[{ label: t('Roles'), value: d.implies, render: () => <RoleLinks roles={d.implies || []} /> }]}
            />
          ),
        },
        {
          key: 'user',
          label: t('Binding Users'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_users"
              deps={[d.id]}
              {...userTable({ mode: 'role', scope: { roleId: d.id, withProjectRole: true, withSystemRole: true } })}
            />
          ),
        },
        {
          key: 'group',
          label: t('Binding Groups'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_groups"
              deps={[d.id]}
              {...groupTable({ mode: 'role', scope: { roleId: d.id } })}
            />
          ),
        },
      ]}
      actions={roleRowActions()}
    />
  );
}
