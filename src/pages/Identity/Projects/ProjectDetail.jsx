import React from 'react';
import { Link } from 'react-router-dom';
import ResourceDetail from '@/components/ResourceDetail';
import ResourcePage from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import { EnabledBadge, detailPath } from '../common';
import { projectRowActions } from './ProjectList';
import { fetchProjectDetail } from '../resources/projects';
import { QuotaOverview } from './quota';
import { userTable } from '../resources/users';
import { groupTable } from '../resources/groups';

export default function ProjectDetail() {
  return (
    <ResourceDetail
      aliasPolicy="keystone:identity:list_projects"
      breadcrumb={[t('Identity'), { title: t('Projects'), path: '/identity/project-admin' }]}
      backPath={({ isAdmin }) => (isAdmin ? '/identity/project-admin' : '/identity/project')}
      fetch={fetchProjectDetail}
      info={(d) => [
        { label: t('ID'), value: d.id, copyable: true },
        { label: t('Project Name'), value: d.name },
        { label: t('Enabled'), value: d.enabled, render: () => <EnabledBadge value={d.enabled} /> },
        {
          label: t('Domain'),
          value: d.domainName,
          render: () => (d.domain_id ? <Link to={detailPath.domain(d.domain_id)}>{d.domainName}</Link> : '-'),
        },
        { label: t('User Num'), value: d.userCount },
        { label: t('User Group Num'), value: d.groupCount },
        { label: t('Tags'), value: (d.tags || []).join(',') },
        { label: t('Description'), value: d.description },
      ]}
      tabs={(d) => [
        {
          key: 'user',
          label: t('Project Users'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_users"
              deps={[d.id]}
              {...userTable({
                mode: 'project',
                scope: { projectId: d.id, withProjectRole: true, withSystemRole: true },
              })}
            />
          ),
        },
        {
          key: 'userGroup',
          label: t('Project User Groups'),
          render: () => (
            <ResourcePage
              embedded
              aliasPolicy="keystone:identity:list_groups"
              deps={[d.id]}
              {...groupTable({ mode: 'project', scope: { projectId: d.id } })}
            />
          ),
        },
        {
          key: 'quota',
          label: t('Project Quota'),
          render: () => <QuotaOverview projectId={d.id} refreshKey={d} />,
        },
      ]}
      actions={projectRowActions()}
    />
  );
}
