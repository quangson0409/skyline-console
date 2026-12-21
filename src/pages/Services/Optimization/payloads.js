/**
 * Pure request builders for the Watcher pages (watcher-dashboard forms.py handle() parity).
 * No i18n / API imports so they stay unit-testable.
 */

/**
 * Safe JSON parse of a textarea value. Never throws.
 * @returns {{ ok: true, value } | { ok: false, reason: 'invalid' | 'type' }}
 */
export const parseJsonText = (text, { expect = 'any', empty } = {}) => {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw) return { ok: true, value: empty };
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
  if (expect === 'object' && !isObject) return { ok: false, reason: 'type' };
  if (expect === 'array' && !Array.isArray(value)) return { ok: false, reason: 'type' };
  return { ok: true, value };
};

const trimmed = (v) => (typeof v === 'string' ? v.trim() : v);

/** Audit template create (legacy payload + Horizon `scope`, [] when empty) */
export const buildAuditTemplateBody = (values = {}) => {
  const scope = parseJsonText(values.scope, { expect: 'array', empty: [] });
  return {
    name: trimmed(values.name || ''),
    description: trimmed(values.description || ''),
    goal: values.goal,
    strategy: values.strategy || undefined,
    scope: scope.ok ? scope.value : [],
  };
};

/** Launch Audit row action on a template (Horizon LaunchAudit: ONESHOT, auto_trigger false) */
export const buildLaunchAuditBody = (template, values = {}) => {
  const auditType = values.audit_type || 'ONESHOT';
  const body = {
    audit_template_uuid: template?.uuid || template?.id,
    audit_type: auditType,
    auto_trigger: false,
  };
  if (auditType === 'CONTINUOUS' && trimmed(values.interval)) body.interval = trimmed(values.interval);
  return body;
};

/** Audit create (Horizon audits/forms.py CreateForm.handle) */
export const buildAuditBody = (values = {}) => {
  const auditType = values.audit_type || 'ONESHOT';
  const body = {
    audit_template_uuid: values.audit_template,
    audit_type: auditType,
    auto_trigger: Boolean(values.auto_trigger),
  };
  if (trimmed(values.name)) body.name = trimmed(values.name);
  if (auditType === 'CONTINUOUS') {
    if (trimmed(values.interval)) body.interval = trimmed(values.interval);
    if (values.start_time) body.start_time = values.start_time;
    if (values.end_time) body.end_time = values.end_time;
  }
  const params = parseJsonText(values.parameters, { expect: 'object', empty: null });
  if (params.ok && params.value && Object.keys(params.value).length) body.parameters = params.value;
  return body;
};

/** Default values of a strategy `parameters_spec` (JSON schema `properties.*.default`) */
export const parameterDefaults = (spec) => {
  const props = spec && typeof spec === 'object' ? spec.properties : null;
  if (!props || typeof props !== 'object') return {};
  return Object.entries(props).reduce((acc, [key, prop]) => {
    if (prop && typeof prop === 'object' && prop.default !== undefined) acc[key] = prop.default;
    return acc;
  }, {});
};

/** global_efficacy / efficacy_indicators as rows: list form (current API) or a single dict (older API) */
export const efficacyRows = (value) => {
  const list = Array.isArray(value) ? value : value && typeof value === 'object' && value.name ? [value] : [];
  return list
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      name: row.name ?? '',
      value: row.value ?? '',
      unit: row.unit ?? '',
      description: row.description ?? '',
    }));
};
