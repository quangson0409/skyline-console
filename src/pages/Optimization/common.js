import { watcherApi } from '@/api/watcher';
import { t } from '@/core/i18n';

export const AUDIT_STATUS_MAP = () => ({
  PENDING: { label: t('Pending'), color: 'default' },
  ONGOING: { label: t('Ongoing'), color: 'processing' },
  SUCCEEDED: { label: t('Succeeded'), color: 'success' },
  FAILED: { label: t('Failed'), color: 'error' },
  CANCELLED: { label: t('Cancelled'), color: 'warning' },
  DELETED: { label: t('Deleted'), color: 'default' },
  SUSPENDED: { label: t('Suspended'), color: 'warning' },
});

export const ACTION_PLAN_STATUS_MAP = () => ({
  RECOMMENDED: { label: t('Recommended'), color: 'purple' },
  PENDING: { label: t('Pending'), color: 'default' },
  ONGOING: { label: t('Executing'), color: 'processing' },
  CANCELLING: { label: t('Cancelling'), color: 'warning' },
  SUPERSEDED: { label: t('Superseded'), color: 'default' },
  SUCCEEDED: { label: t('Succeeded'), color: 'success' },
  FAILED: { label: t('Failed'), color: 'error' },
  CANCELLED: { label: t('Cancelled'), color: 'warning' },
  DELETED: { label: t('Deleted'), color: 'default' },
});

export const AUDIT_TYPE_OPTIONS = () => [
  { label: t('One-shot (ONESHOT)'), value: 'ONESHOT' },
  { label: t('Continuous (CONTINUOUS)'), value: 'CONTINUOUS' },
];

export const isAuditTransition = (item) => {
  const st = String(item?.state || '').toUpperCase();
  return st === 'PENDING' || st === 'ONGOING';
};

export const isActionPlanTransition = (item) => ['PENDING', 'ONGOING', 'CANCELLING'].includes(planState(item));

export function planState(item) {
  return String(item?.state || '').toUpperCase();
}

/** Action plan actions, shared by the list and the detail page (Watcher policy names) */
export const startActionPlanAction = () => ({
  id: 'start',
  type: 'confirm',
  title: t('Execute Action Plan'),
  buttonText: t('Execute Plan'),
  actionName: t('Execute Plan'),
  confirmText: () =>
    t(
      'Watcher Applier will start executing the optimization plan (e.g., live migrating virtual machines between hypervisors). Do you want to proceed?'
    ),
  policy: 'action_plan:start',
  allowed: (plan) => planState(plan) === 'RECOMMENDED',
  onSubmit: (plan) => watcherApi.startActionPlan(plan.uuid || plan.id),
});

export const cancelActionPlanAction = () => ({
  id: 'cancel',
  type: 'confirm',
  title: t('Cancel Execution'),
  actionName: t('Cancel Plan'),
  confirmText: () => t('Are you sure you want to cancel this action plan?'),
  isDanger: true,
  okText: t('Cancel Plan'),
  policy: 'action_plan:update',
  allowed: (plan) => ['PENDING', 'ONGOING'].includes(planState(plan)),
  onSubmit: (plan) => watcherApi.cancelActionPlan(plan.uuid || plan.id),
});
