import React from 'react';
import { Link } from 'react-router-dom';
import ResourceDetail from '@/components/ResourceDetail';
import ResourcePage from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { detailPath } from '../common';
import { groupRowActions } from './UserGroupList';
import { fetchGroupDetail } from '../resources/groups';
import { projectTable } from '../resources/projects';
import { userTable } from '../resources/users';

export default function UserGroupDetail() {
  return (
    <ResourceDetail
      aliasPolicy="keystone:identity:get_group"
      breadcrumb={[t('Identity'), { title: t('User Groups'), path: '/identity/user-group-admin' }]}
      backPath="/identity/user-group-admin"
      fetch={fetchGroupDetail}
      info={(d) => [
        { label: t('ID'), value: d.id, copyable: true },
        { label: t('User Group Name'), value: d.name },
        {
          label: t('Domain'),
          value: d.domainName,
          render: () =>
            d.domain_id ? <Link to={detailPath.domain(d.domain_id)}>{d.domain?.name || d.domain_id}</Link> : '-',
        },
        { label: t('User Num'), value: d.userCount },
        { label: t('Description'), value: d.description },
      ]}
      tabs={(d) => [
        {
          key: 'project',
          label: t('Subordinate Projects'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_projects"
              deps={[d.id]}
              {...projectTable({ mode: 'group', scope: { groupId: d.id } })}
            />
          ),
        },
        {
          key: 'user',
          label: t('Users'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_users"
              deps={[d.id]}
              {...userTable({ mode: 'group', scope: { groupId: d.id, withProjectRole: false, withSystemRole: true } })}
            />
          ),
        },
      ]}
      actions={groupRowActions()}
    />
  );
}
