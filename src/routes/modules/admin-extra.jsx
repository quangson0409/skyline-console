import { lazy } from 'react';

/* Instance-HA (legacy pages/ha/routes/index.js) */
const SegmentList = lazy(() => import('@/pages/Services/HA/Segments/SegmentList'));
const SegmentCreate = lazy(() => import('@/pages/Services/HA/Segments/SegmentCreate'));
const SegmentDetail = lazy(() => import('@/pages/Services/HA/Segments/SegmentDetail'));
const HostList = lazy(() => import('@/pages/Services/HA/Hosts/HostList'));
const HostDetail = lazy(() => import('@/pages/Services/HA/Hosts/HostDetail'));
const NotificationList = lazy(() => import('@/pages/Services/HA/Notifications/NotificationList'));
const NotificationDetail = lazy(() => import('@/pages/Services/HA/Notifications/NotificationDetail'));

/* Monitor Center (legacy pages/monitor/routes/index.js) */
const MonitorOverview = lazy(() => import('@/pages/Monitor/Overview'));
const PhysicalNode = lazy(() => import('@/pages/Monitor/PhysicalNode'));
const StorageCluster = lazy(() => import('@/pages/Monitor/StorageCluster'));
const OpenstackService = lazy(() => import('@/pages/Monitor/OpenstackService'));
const OtherService = lazy(() => import('@/pages/Monitor/OtherService'));

/* Global settings (legacy pages/configuration/routes/index.js) */
const SystemInfo = lazy(() => import('@/pages/Configuration/SystemInfo/SystemInfo'));
const NeutronAgentDetail = lazy(() => import('@/pages/Configuration/SystemInfo/NeutronAgentDetail'));
const SettingList = lazy(() => import('@/pages/Configuration/Setting/SettingList'));
const MetadataList = lazy(() => import('@/pages/Configuration/Metadata/MetadataList'));
const MetadataDetail = lazy(() => import('@/pages/Configuration/Metadata/MetadataDetail'));

/* Maintenance (legacy pages/management/routes/index.js) */
const RecycleBinList = lazy(() => import('@/pages/Management/RecycleBin/RecycleBinList'));
const AuditLogList = lazy(() => import('@/pages/Management/AuditLogs/AuditLogList'));
/* Quota and project requests (Adjutant, docs/ADJUTANT.md) */
const RequestsPage = lazy(() => import('@/pages/Management/Requests/RequestsPage'));
const RequestApprovalPage = lazy(() => import('@/pages/Management/Requests/RequestApprovalPage'));
const RecycleBinDetail = lazy(() => import('@/pages/Management/RecycleBin/RecycleBinDetail'));

/* Optimization (Watcher - OpenStack Optimization Service) */
const AuditTemplateList = lazy(() => import('@/pages/Services/Optimization/AuditTemplates/AuditTemplateList'));
const AuditTemplateDetail = lazy(() => import('@/pages/Services/Optimization/AuditTemplates/AuditTemplateDetail'));
const AuditList = lazy(() => import('@/pages/Services/Optimization/Audits/AuditList'));
const AuditDetail = lazy(() => import('@/pages/Services/Optimization/Audits/AuditDetail'));
const ActionPlanList = lazy(() => import('@/pages/Services/Optimization/ActionPlans/ActionPlanList'));
const ActionPlanDetail = lazy(() => import('@/pages/Services/Optimization/ActionPlans/ActionPlanDetail'));
const GoalList = lazy(() => import('@/pages/Services/Optimization/Goals/GoalList'));
const GoalDetail = lazy(() => import('@/pages/Services/Optimization/Goals/GoalDetail'));
const StrategyList = lazy(() => import('@/pages/Services/Optimization/Strategies/StrategyList'));
const StrategyDetail = lazy(() => import('@/pages/Services/Optimization/Strategies/StrategyDetail'));

export default [
  { path: 'ha/segments-admin', component: SegmentList },
  { path: 'ha/segments-admin/create-step-admin', component: SegmentCreate },
  { path: 'ha/segments-admin/detail/:id', component: SegmentDetail },
  { path: 'ha/hosts-admin', component: HostList },
  { path: 'ha/hosts-admin/detail/:id', component: HostDetail },
  { path: 'ha/notifications-admin', component: NotificationList },
  { path: 'ha/notifications-admin/detail/:id', component: NotificationDetail },

  { path: 'monitor-center/overview-admin', component: MonitorOverview },
  { path: 'monitor-center/physical-node-admin', component: PhysicalNode },
  { path: 'monitor-center/storage-cluster-admin', component: StorageCluster },
  { path: 'monitor-center/openstack-service-admin', component: OpenstackService },
  { path: 'monitor-center/other-service-admin', component: OtherService },

  { path: 'configuration-admin/info', component: SystemInfo },
  { path: 'configuration-admin/neutron/detail/:id', component: NeutronAgentDetail },
  { path: 'configuration-admin/setting', component: SettingList },
  { path: 'configuration-admin/metadata', component: MetadataList },
  { path: 'configuration-admin/metadata/detail/:id', component: MetadataDetail },

  { path: 'management/recycle-bin', component: RecycleBinList },
  { path: 'management/recycle-bin/detail/:id', component: RecycleBinDetail },
  { path: 'management/recycle-bin-admin', component: RecycleBinList },
  { path: 'management/recycle-bin-admin/detail/:id', component: RecycleBinDetail },

  // audit trail written by audit-proxy: own activity / all users (administrators)
  { path: 'management/audit-logs', component: AuditLogList },
  { path: 'management/audit-logs-admin', component: AuditLogList },
  { path: 'management/request', component: RequestsPage },
  { path: 'management/request-admin', component: RequestApprovalPage },

  // Watcher Optimization routes (Admin)
  { path: 'optimization/audit-templates-admin', component: AuditTemplateList },
  { path: 'optimization/audit-templates-admin/detail/:id', component: AuditTemplateDetail },
  { path: 'optimization/audits-admin', component: AuditList },
  { path: 'optimization/audits-admin/detail/:id', component: AuditDetail },
  { path: 'optimization/action-plans-admin', component: ActionPlanList },
  { path: 'optimization/action-plans-admin/detail/:id', component: ActionPlanDetail },
  { path: 'optimization/goals-admin', component: GoalList },
  { path: 'optimization/goals-admin/detail/:id', component: GoalDetail },
  { path: 'optimization/strategies-admin', component: StrategyList },
  { path: 'optimization/strategies-admin/detail/:id', component: StrategyDetail },
];
