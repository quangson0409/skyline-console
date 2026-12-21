import React, { useEffect, useMemo, useState } from 'react';
import { DatePicker, Form, Input, Select, Typography } from 'antd';
import { watcherApi } from '@/api/services/watcher';
import { deleteAction } from '@/components/ResourcePage';
import { t } from '@/core/i18n';
import {
  buildAuditBody,
  buildAuditTemplateBody,
  buildLaunchAuditBody,
  parameterDefaults,
  parseJsonText,
} from './payloads';
import { AUDIT_TYPE_OPTIONS, hasUuid, planState } from './common';

/* ------------------------------------------------------------------ validation */

/** antd rule: the textarea must hold JSON of the expected type (empty allowed). Parsed safely, never thrown. */
export const jsonRule = (expect) => ({
  validator: (_, value) => {
    const res = parseJsonText(value, { expect });
    if (res.ok) return Promise.resolve();
    if (res.reason === 'type') {
      return Promise.reject(new Error(expect === 'array' ? t('Must be a JSON array') : t('Must be a JSON object')));
    }
    return Promise.reject(new Error(t('Invalid JSON format')));
  },
});

// Watcher accepts the interval in seconds or as a cron expression (5 or 6 fields)
const INTERVAL_RE = /^(\d+|(\S+\s+){4,5}\S+)$/;
export const intervalRule = () => ({
  validator: (_, value) =>
    !value || INTERVAL_RE.test(String(value).trim())
      ? Promise.resolve()
      : Promise.reject(new Error(t('Enter seconds (e.g. 3600) or a cron expression (e.g. */30 * * * *)'))),
});

const endAfterStartRule = ({ getFieldValue }) => ({
  validator: (_, value) => {
    const start = getFieldValue('start_time');
    if (!value || !start || value.isAfter(start)) return Promise.resolve();
    return Promise.reject(new Error(t('End time must be later than start time')));
  },
});

const isoLocal = (d) => (d && typeof d.format === 'function' ? d.format('YYYY-MM-DDTHH:mm:ss') : undefined);

/* ------------------------------------------------------------------ option loaders */

const optionLabel = (r) => (r.display_name && r.display_name !== r.name ? `${r.display_name} (${r.name})` : r.name);

const loadGoalsAndStrategies = async () => {
  const [g, s] = await Promise.all([
    watcherApi.listGoals().catch(() => ({ goals: [] })),
    watcherApi.listStrategies().catch(() => ({ strategies: [] })),
  ]);
  return { goals: g?.goals || [], strategies: s?.strategies || [] };
};

/* ------------------------------------------------------------------ custom fields */

/** Strategy select filtered by the chosen goal (Horizon DynamicChoiceField). Clears an out-of-goal value. */
function StrategySelect({ form, strategies, value, onChange }) {
  const goal = Form.useWatch('goal', form);
  const options = useMemo(
    () =>
      strategies
        .filter((s) => goal && (s.goal_name === goal || s.goal_uuid === goal))
        .map((s) => ({ label: optionLabel(s), value: s.name })),
    [strategies, goal]
  );
  useEffect(() => {
    if (value && !options.some((o) => o.value === value)) onChange?.(undefined);
  }, [options, value, onChange]);
  return (
    <Select
      allowClear
      showSearch
      value={value}
      onChange={onChange}
      options={options}
      disabled={!goal}
      placeholder={t('Auto-selected by Watcher Decision Engine')}
    />
  );
}

/** Strategy parameters (JSON object), prefilled with the defaults of the template's strategy parameters_spec */
function ParametersInput({ form, templates, value, onChange }) {
  const templateId = Form.useWatch('audit_template', form);
  const [spec, setSpec] = useState(null);

  useEffect(() => {
    let alive = true;
    setSpec(null);
    const tpl = templates.find((x) => x.uuid === templateId);
    const strategyId = tpl?.strategy_uuid || tpl?.strategy_name;
    if (!strategyId) return undefined;
    watcherApi
      .getStrategy(strategyId)
      .then((s) => {
        if (!alive) return;
        const parametersSpec = s?.parameters_spec || null;
        setSpec(parametersSpec);
        const defaults = parameterDefaults(parametersSpec);
        onChange?.(Object.keys(defaults).length ? JSON.stringify(defaults, null, 2) : '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId, templates]);

  const names = Object.keys(spec?.properties || {});
  return (
    <>
      <Input.TextArea
        rows={6}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={'{\n  "threshold": 25\n}'}
        style={{ fontFamily: 'var(--sk-font-mono, monospace)' }}
      />
      {names.length ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('Strategy parameters')}: {names.join(', ')}
        </Typography.Text>
      ) : null}
    </>
  );
}

const DateTimeInput = (props) => <DatePicker showTime style={{ width: '100%' }} {...props} />;

/* ------------------------------------------------------------------ audit templates */

export const createAuditTemplateAction = () => ({
  id: 'create',
  type: 'modal',
  title: t('Create Audit Template'),
  buttonText: t('Create Audit Template'),
  policy: 'audit_template:create',
  width: 640,
  getFormItems: async () => {
    const { goals, strategies } = await loadGoalsAndStrategies();
    return [
      {
        name: 'name',
        label: t('Name'),
        type: 'input',
        required: true,
        placeholder: t('e.g. workload-balancing-daily'),
      },
      { name: 'description', label: t('Description'), type: 'textarea', rows: 3 },
      {
        name: 'goal',
        label: t('Optimization Goal'),
        type: 'select',
        required: true,
        options: goals.map((g) => ({ label: optionLabel(g), value: g.name })),
      },
      {
        name: 'strategy',
        label: t('Strategy (Optional)'),
        render: ({ form }) => <StrategySelect form={form} strategies={strategies} />,
      },
      {
        name: 'scope',
        label: t('Scope (JSON)'),
        type: 'textarea',
        rows: 5,
        placeholder: '[{"compute": [{"host_aggregates": [{"id": 1}]}]}]',
        tip: t('Optional audit scope as a JSON array. Leave empty to audit the whole cluster.'),
        rules: [jsonRule('array')],
      },
    ];
  },
  onSubmit: (values) => watcherApi.createAuditTemplate(buildAuditTemplateBody(values)),
});

/** Horizon LaunchAudit (ONESHOT, auto_trigger false); the mode select keeps the existing modal */
export const launchAuditAction = ({ onLaunched } = {}) => ({
  id: 'launch',
  type: 'modal',
  title: t('Launch Cluster Audit'),
  buttonText: t('Launch Audit'),
  policy: 'audit:create',
  getDefaultValues: (item) => ({ template_name: item?.name || item?.uuid, audit_type: 'ONESHOT' }),
  formItems: [
    { name: 'template_name', label: t('Audit Template'), type: 'label' },
    {
      name: 'audit_type',
      label: t('Audit Execution Mode'),
      type: 'select',
      required: true,
      options: AUDIT_TYPE_OPTIONS(),
    },
    {
      name: 'interval',
      label: t('Interval'),
      type: 'input',
      required: true,
      placeholder: '3600',
      rules: [intervalRule()],
      visible: (v) => v.audit_type === 'CONTINUOUS',
    },
  ],
  onSubmit: async (values, item) => {
    const res = await watcherApi.createAudit(buildLaunchAuditBody(item, values));
    onLaunched?.(res);
    return res;
  },
});

export const deleteAuditTemplateAction = () =>
  deleteAction({
    name: t('Audit Template'),
    policy: 'audit_template:delete',
    allowed: hasUuid,
    onDelete: (r) => watcherApi.deleteAuditTemplate(r.uuid),
  });

/* ------------------------------------------------------------------ audits */

const auditBusy = (audit) => ['PENDING', 'ONGOING'].includes(planState(audit));

export const createAuditAction = () => ({
  id: 'create',
  type: 'modal',
  title: t('Create Audit'),
  buttonText: t('Create Audit'),
  policy: 'audit:create',
  width: 640,
  getDefaultValues: () => ({ audit_type: 'ONESHOT', auto_trigger: false }),
  getFormItems: async () => {
    const res = await watcherApi.listAuditTemplatesDetail().catch(() => watcherApi.listAuditTemplates());
    const templates = res?.audit_templates || [];
    return [
      {
        name: 'audit_template',
        label: t('Audit Template'),
        type: 'select',
        required: true,
        options: templates.map((x) => ({ label: x.name || x.uuid, value: x.uuid })),
      },
      {
        name: 'name',
        label: t('Name'),
        type: 'input',
        tip: t("An audit name should not duplicate with existed audits' names."),
      },
      { name: 'audit_type', label: t('Audit Type'), type: 'select', required: true, options: AUDIT_TYPE_OPTIONS() },
      {
        name: 'interval',
        label: t('Interval'),
        type: 'input',
        required: true,
        placeholder: '3600',
        tip: t('Seconds or a cron expression'),
        rules: [intervalRule()],
        visible: (v) => v.audit_type === 'CONTINUOUS',
      },
      {
        name: 'start_time',
        label: t('Start Time'),
        render: () => <DateTimeInput />,
        visible: (v) => v.audit_type === 'CONTINUOUS',
      },
      {
        name: 'end_time',
        label: t('End Time'),
        render: () => <DateTimeInput />,
        rules: [endAfterStartRule],
        dependencies: ['start_time'],
        visible: (v) => v.audit_type === 'CONTINUOUS',
      },
      { name: 'auto_trigger', label: t('Auto Trigger'), type: 'switch' },
      {
        name: 'parameters',
        label: t('Strategy Parameters (JSON)'),
        rules: [jsonRule('object')],
        render: ({ form }) => <ParametersInput form={form} templates={templates} />,
      },
    ];
  },
  onSubmit: (values) =>
    watcherApi.createAudit(
      buildAuditBody({ ...values, start_time: isoLocal(values.start_time), end_time: isoLocal(values.end_time) })
    ),
});

export const cancelAuditAction = () => ({
  id: 'cancel-audit',
  type: 'confirm',
  title: t('Cancel Audit'),
  actionName: t('Cancel Audit'),
  isDanger: true,
  policy: 'audit:update',
  allowed: (audit) => hasUuid(audit) && auditBusy(audit),
  onSubmit: (audit) => watcherApi.cancelAudit(audit.uuid),
});

export const deleteAuditAction = () =>
  deleteAction({
    name: t('Audit'),
    policy: 'audit:delete',
    allowed: (audit) => hasUuid(audit) && !auditBusy(audit),
    onDelete: (r) => watcherApi.deleteAudit(r.uuid),
  });

/** Horizon GoToActionPlan: the plan itself when there is exactly one, else the plan list filtered by audit */
export const goToActionPlanAction = (navigate) => ({
  id: 'go-action-plan',
  type: 'custom',
  title: t('Go to Action Plan'),
  policy: 'action_plan:get_all',
  onExecute: async (audit) => {
    const id = audit.uuid;
    let plans = [];
    try {
      plans =
        (await watcherApi.listActionPlans({ audit_uuid: id, limit: 2, sort_key: 'created_at', sort_dir: 'desc' }))
          ?.action_plans || [];
    } catch {
      plans = [];
    }
    if (plans.length === 1) navigate(`/optimization/action-plans-admin/detail/${plans[0].uuid}`);
    else navigate(`/optimization/action-plans-admin?audit=${encodeURIComponent(id)}`);
  },
});
