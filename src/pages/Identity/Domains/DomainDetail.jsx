import React from 'react';
import ResourceDetail from '@/components/ResourceDetail';
import ResourcePage from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { EnabledBadge } from '../common';
import { fetchDomainDetail, domainRowActions } from './DomainList';
import { projectTable } from '../resources/projects';
import { userTable } from '../resources/users';
import { groupTable } from '../resources/groups';

export default function DomainDetail() {
  return (
    <ResourceDetail
      aliasPolicy="keystone:identity:get_domain"
      breadcrumb={[t('Identity'), { title: t('Domains'), path: '/identity/domain-admin' }]}
      backPath="/identity/domain-admin"
      fetch={fetchDomainDetail}
      info={(d) => [
        { label: t('ID'), value: d.id, copyable: true },
        { label: t('Domain Name'), value: d.name },
        { label: t('Enabled'), value: d.enabled, render: () => <EnabledBadge value={d.enabled} /> },
        { label: t('Project Num'), value: d.projectCount },
        { label: t('User Num'), value: d.userCount },
        { label: t('User Group Num'), value: d.groupCount },
        { label: t('Description'), value: d.description },
      ]}
      tabs={(d) => [
        {
          key: 'project',
          label: t('Projects'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_projects"
              deps={[d.id]}
              {...projectTable({ mode: 'domain', scope: { domainId: d.id }, filters: { inDomain: true } })}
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
              {...userTable({
                mode: 'domain',
                scope: { domainId: d.id, withProjectRole: false, withSystemRole: true },
                filters: { inDomain: true },
              })}
            />
          ),
        },
        {
          key: 'userGroup',
          label: t('User Groups'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_groups"
              deps={[d.id]}
              {...groupTable({ mode: 'domain', scope: { domainId: d.id }, filters: { inDomain: true } })}
            />
          ),
        },
      ]}
      actions={domainRowActions()}
    />
  );
}
