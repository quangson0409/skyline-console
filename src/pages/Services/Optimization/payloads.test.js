import { describe, expect, it } from 'vitest';
import {
  buildAuditBody,
  buildAuditTemplateBody,
  buildLaunchAuditBody,
  efficacyRows,
  parameterDefaults,
  parseJsonText,
} from './payloads';

describe('parseJsonText', () => {
  it('returns the empty value for blank input', () => {
    expect(parseJsonText('  ', { expect: 'array', empty: [] })).toEqual({ ok: true, value: [] });
  });

  it('rejects invalid JSON without throwing', () => {
    expect(parseJsonText('{"a":', { expect: 'object' })).toEqual({ ok: false, reason: 'invalid' });
    expect(parseJsonText('<img src=x onerror=alert(1)>', { expect: 'object' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('rejects the wrong JSON type', () => {
    expect(parseJsonText('{"a":1}', { expect: 'array' })).toEqual({ ok: false, reason: 'type' });
    expect(parseJsonText('[1]', { expect: 'object' })).toEqual({ ok: false, reason: 'type' });
    expect(parseJsonText('null', { expect: 'object' })).toEqual({ ok: false, reason: 'type' });
  });

  it('parses a valid value', () => {
    expect(parseJsonText('[{"compute": []}]', { expect: 'array' })).toEqual({ ok: true, value: [{ compute: [] }] });
  });
});

describe('buildAuditTemplateBody', () => {
  it('keeps the legacy payload and adds scope ([] when empty)', () => {
    expect(buildAuditTemplateBody({ name: ' t1 ', description: ' d ', goal: 'dummy', strategy: '' })).toEqual({
      name: 't1',
      description: 'd',
      goal: 'dummy',
      strategy: undefined,
      scope: [],
    });
  });

  it('sends the parsed scope and the chosen strategy', () => {
    const body = buildAuditTemplateBody({
      name: 't',
      goal: 'server_consolidation',
      strategy: 'vm_workload_consolidation',
      scope: '[{"compute": [{"host_aggregates": [{"id": 1}]}]}]',
    });
    expect(body.strategy).toBe('vm_workload_consolidation');
    expect(body.scope).toEqual([{ compute: [{ host_aggregates: [{ id: 1 }] }] }]);
  });
});

describe('buildLaunchAuditBody', () => {
  it('sends audit_type (not type) and auto_trigger false', () => {
    expect(buildLaunchAuditBody({ uuid: 'tpl-1' })).toEqual({
      audit_template_uuid: 'tpl-1',
      audit_type: 'ONESHOT',
      auto_trigger: false,
    });
  });

  it('adds the interval for a continuous launch', () => {
    expect(buildLaunchAuditBody({ uuid: 'tpl-1' }, { audit_type: 'CONTINUOUS', interval: ' 3600 ' })).toEqual({
      audit_template_uuid: 'tpl-1',
      audit_type: 'CONTINUOUS',
      auto_trigger: false,
      interval: '3600',
    });
  });
});

describe('buildAuditBody', () => {
  it('builds a oneshot audit like Horizon (no interval, no times)', () => {
    expect(
      buildAuditBody({
        audit_template: 'tpl',
        name: ' a1 ',
        audit_type: 'ONESHOT',
        interval: '60',
        start_time: '2026-12-04T10:00:00',
        auto_trigger: true,
        parameters: '',
      })
    ).toEqual({ audit_template_uuid: 'tpl', audit_type: 'ONESHOT', auto_trigger: true, name: 'a1' });
  });

  it('builds a continuous audit with interval, times and parameters', () => {
    expect(
      buildAuditBody({
        audit_template: 'tpl',
        audit_type: 'CONTINUOUS',
        interval: '*/30 * * * *',
        start_time: '2026-12-04T10:00:00',
        end_time: '2026-12-05T10:00:00',
        parameters: '{"threshold": 25}',
      })
    ).toEqual({
      audit_template_uuid: 'tpl',
      audit_type: 'CONTINUOUS',
      auto_trigger: false,
      interval: '*/30 * * * *',
      start_time: '2026-12-04T10:00:00',
      end_time: '2026-12-05T10:00:00',
      parameters: { threshold: 25 },
    });
  });

  it('builds an EVENT audit without interval', () => {
    expect(buildAuditBody({ audit_template: 'tpl', audit_type: 'EVENT', interval: '60' })).toEqual({
      audit_template_uuid: 'tpl',
      audit_type: 'EVENT',
      auto_trigger: false,
    });
  });
});

describe('parameterDefaults', () => {
  it('collects the defaults of a JSON-schema parameters_spec', () => {
    expect(
      parameterDefaults({
        properties: { threshold: { type: 'number', default: 25 }, period: { type: 'number' }, mode: { default: 'x' } },
      })
    ).toEqual({ threshold: 25, mode: 'x' });
    expect(parameterDefaults(null)).toEqual({});
  });
});

describe('efficacyRows', () => {
  it('accepts the list form', () => {
    expect(efficacyRows([{ name: 'a', value: 1, unit: '%', description: 'd' }])).toEqual([
      { name: 'a', value: 1, unit: '%', description: 'd' },
    ]);
  });

  it('accepts the legacy dict form and empty values', () => {
    expect(efficacyRows({ name: 'a', value: 2, unit: '' })).toEqual([
      { name: 'a', value: 2, unit: '', description: '' },
    ]);
    expect(efficacyRows(null)).toEqual([]);
    expect(efficacyRows({})).toEqual([]);
  });
});
