/**
 * Packet Path & Bandwidth Diagnostic Probe Modal
 *
 * Shows only data that exists:
 *   1. Interface telemetry from Nova server diagnostics (nic_details counters, admin-only by default policy),
 *      falling back to Prometheus libvirt metrics; "—" when neither is available.
 *   2. The logical Neutron path (gateway -> router -> network -> security groups -> port) with real
 *      network MTU / type, port MAC / status and group names.
 *   3. A static security group check (probeRules.js): no packet is sent, the rules of the instance port
 *      are evaluated for the chosen protocol / port.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Col, InputNumber, Modal, Radio, Row, Space, Switch, Tag, message } from 'antd';
import {
  CheckCircleFilled,
  CloseCircleFilled,
  CloudServerOutlined,
  CompassOutlined,
  DashboardOutlined,
  GlobalOutlined,
  LoadingOutlined,
  NodeIndexOutlined,
  QuestionCircleFilled,
  ReloadOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { monitorApi } from '@/api/console/monitor';
import { novaApi } from '@/api/compute/nova';
import { t } from '@/core/i18n';
import { ethertypeOf, evaluateIngress, ruleSource } from './probeRules';
import {
  averageBps,
  bpsBetween,
  formatBytes,
  formatCount,
  formatRate,
  lossPercent,
  nicCounters,
  pickNic,
} from './probeTelemetry';

const LIVE_INTERVAL_MS = 5000;
// second sample shortly after opening, so a rate shows without waiting a full live interval
const FIRST_RATE_DELAY_MS = 2000;
const STEP_DELAY_MS = 180;
const EMPTY_METRICS = {
  rxBps: null,
  txBps: null,
  rxAvgBps: null,
  txAvgBps: null,
  rxBytes: null,
  txBytes: null,
  rxPackets: null,
  txPackets: null,
  rxDrop: null,
  txDrop: null,
  rxErrors: null,
  txErrors: null,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const promValue = (res) => {
  const v = Number(res?.data?.result?.[0]?.value?.[1]);
  return Number.isFinite(v) ? v : null;
};

const show = (v, suffix = '') => (v == null ? '—' : `${v}${suffix}`);

export default function PacketProbeModal({
  open,
  onClose,
  targetNode,
  tracedData,
  ports = [],
  networks = [],
  securityGroups = [],
  isDark = false,
}) {
  const [testing, setTesting] = useState(false);
  const [testPort, setTestPort] = useState(80);
  const [protocol, setProtocol] = useState('tcp');
  const [testResult, setTestResult] = useState(null);

  const [traversalStep, setTraversalStep] = useState(null); // null | 1..5
  const [isTestingTraversal, setIsTestingTraversal] = useState(false);
  const [liveStream, setLiveStream] = useState(true);
  const [lastProbeTime, setLastProbeTime] = useState(() => new Date().toLocaleTimeString());
  const [probeSeq, setProbeSeq] = useState(0);

  const [metrics, setMetrics] = useState(EMPTY_METRICS);
  // null while the first query runs, then 'nova' | 'prometheus' | 'none'
  const [telemetrySource, setTelemetrySource] = useState(null);

  const lastSampleRef = useRef(null);
  const diagnosticsDeniedRef = useRef(false);
  const runIdRef = useRef(0);

  const vmId = targetNode?.rawId || targetNode?.id;

  const vmPorts = useMemo(() => (vmId ? ports.filter((p) => p.device_id === vmId) : []), [vmId, ports]);

  const fixedIp =
    targetNode?.subLabel || targetNode?.fixedAddresses?.[0] || vmPorts[0]?.fixed_ips?.[0]?.ip_address || null;
  const fip = targetNode?.fipText || targetNode?.raw?.floating_addresses?.[0] || null;

  // the port carrying the probed fixed IP, else the first port of the instance
  const probePort = useMemo(
    () => vmPorts.find((p) => (p.fixed_ips || []).some((ip) => ip.ip_address === fixedIp)) || vmPorts[0] || null,
    [vmPorts, fixedIp]
  );
  const network = useMemo(() => networks.find((n) => n.id === probePort?.network_id) || null, [networks, probePort]);
  const ethertype = ethertypeOf(fixedIp);

  const portGroups = useMemo(() => {
    const ids = new Set(probePort?.security_groups || []);
    return securityGroups.filter((sg) => ids.has(sg.id));
  }, [probePort, securityGroups]);

  // groups shown when the port itself is unknown (server payload only carries names)
  const displayGroups = useMemo(() => {
    if (probePort) return portGroups;
    const names = new Set((targetNode?.raw?.security_groups || []).map((g) => g.name));
    return securityGroups.filter((sg) => names.has(sg.name));
  }, [probePort, portGroups, targetNode, securityGroups]);

  const ingressRuleCount = portGroups.reduce(
    (n, g) => n + (g.security_group_rules || []).filter((r) => r.direction === 'ingress').length,
    0
  );

  const readNova = async () => {
    const data = await novaApi.getServerDiagnostics(vmId);
    const nic = pickNic(data, probePort?.mac_address);
    if (!nic) return false;
    const c = nicCounters(nic);
    const now = performance.now();
    const prev = lastSampleRef.current?.vmId === vmId ? lastSampleRef.current : null;
    const seconds = prev ? (now - prev.time) / 1000 : 0;
    lastSampleRef.current = { vmId, time: now, rxBytes: c.rxBytes, txBytes: c.txBytes };
    setMetrics((m) => ({
      ...c,
      rxBps: bpsBetween(c.rxBytes, prev?.rxBytes, seconds) ?? m.rxBps,
      txBps: bpsBetween(c.txBytes, prev?.txBytes, seconds) ?? m.txBps,
      rxAvgBps: averageBps(c.rxBytes, data?.uptime),
      txAvgBps: averageBps(c.txBytes, data?.uptime),
    }));
    setTelemetrySource('nova');
    return true;
  };

  const readPrometheus = async () => {
    const q = (metric) => `sum(irate(${metric}{instance_id="${vmId}"}[1m])) * 8`;
    const [rx, tx] = await Promise.all([
      monitorApi.query(q('libvirt_domain_interface_stats_receive_bytes_total')).catch(() => null),
      monitorApi.query(q('libvirt_domain_interface_stats_transmit_bytes_total')).catch(() => null),
    ]);
    const rxBps = promValue(rx);
    const txBps = promValue(tx);
    if (rxBps == null && txBps == null) return false;
    setMetrics((m) => ({ ...m, rxBps, txBps }));
    setTelemetrySource('prometheus');
    return true;
  };

  const fetchTelemetry = async () => {
    if (!vmId) return;
    if (!diagnosticsDeniedRef.current) {
      try {
        if (await readNova()) return;
      } catch (e) {
        // 403: policy denies diagnostics, 501: hypervisor driver does not implement it -> stop asking Nova
        if ([403, 501].includes(e?.response?.status)) diagnosticsDeniedRef.current = true;
      }
    }
    if (!(await readPrometheus())) {
      setMetrics(EMPTY_METRICS);
      setTelemetrySource('none');
    }
  };

  const describe = (result, proto, portNum) => {
    const portText = proto === 'icmp' ? 'Echo' : portNum;
    switch (result.reason) {
      case 'rule':
        return t('Allowed: ingress {proto} {port} matches rule {ruleId} in security group "{sg}" (source: {source}).', {
          proto: proto.toUpperCase(),
          port: portText,
          ruleId: `[#${result.rule.id.slice(0, 8)}]`,
          sg: result.group.name,
          source: ruleSource(result.rule, securityGroups, ethertype),
        });
      case 'port-security-disabled':
        return t('Allowed: port security is disabled on this port, so security groups do not filter it.');
      case 'no-groups':
        return t('Blocked: port security is enabled but the port has no security group, so all ingress is dropped.');
      case 'no-port':
        return t('Unknown: the Neutron port of this instance was not found, so its security groups cannot be checked.');
      default:
        return t('Blocked: no ingress rule in security groups ({sgs}) allows {proto} {port}.', {
          sgs: portGroups.map((g) => g.name).join(', '),
          proto: proto.toUpperCase(),
          port: portText,
        });
    }
  };

  // Static security group check, animated along the logical path
  const executeTraversalTest = async (portNum, proto, showNotification = true) => {
    runIdRef.current += 1;
    const runId = runIdRef.current;
    setIsTestingTraversal(true);
    setTestResult(null);

    const result = evaluateIngress({
      port: probePort,
      groups: portGroups,
      protocol: proto,
      portNumber: portNum,
      ethertype,
    });
    const lastStep = result.verdict === 'allowed' ? 5 : 4;
    for (let step = 1; step <= lastStep; step += 1) {
      setTraversalStep(step);
      // eslint-disable-next-line no-await-in-loop
      await sleep(STEP_DELAY_MS);
      if (runId !== runIdRef.current) return;
    }

    setTraversalStep(null);
    setIsTestingTraversal(false);
    setLastProbeTime(new Date().toLocaleTimeString());
    setTestResult({ verdict: result.verdict, message: describe(result, proto, portNum) });

    if (showNotification) {
      const port = proto === 'icmp' ? 'ICMP' : portNum;
      if (result.verdict === 'allowed') message.success(t('Port {port} is allowed by the security groups', { port }));
      else if (result.verdict === 'blocked')
        message.warning(t('Port {port} is blocked by the security groups', { port }));
      else message.info(t('Security groups of this instance could not be checked'));
    }
  };

  // Reset per instance; cancel a running check when the modal closes
  useEffect(() => {
    runIdRef.current += 1;
    lastSampleRef.current = null;
    diagnosticsDeniedRef.current = false;
    setMetrics(EMPTY_METRICS);
    setTelemetrySource(null);
    setTraversalStep(null);
    setIsTestingTraversal(false);
    setTestResult(null);
    if (!open) return undefined;
    fetchTelemetry();
    executeTraversalTest(testPort, protocol, false);
    const second = setTimeout(fetchTelemetry, FIRST_RATE_DELAY_MS);
    return () => clearTimeout(second);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vmId]);

  useEffect(() => {
    if (!open || !liveStream) return undefined;
    const interval = setInterval(() => {
      fetchTelemetry();
      setLastProbeTime(new Date().toLocaleTimeString());
      setProbeSeq((s) => s + 1);
    }, LIVE_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, liveStream, vmId]);

  const handleRunProbe = async () => {
    setTesting(true);
    await fetchTelemetry();
    setTesting(false);
    setLastProbeTime(new Date().toLocaleTimeString());
    setProbeSeq((s) => s + 1);
  };

  // Color schemes
  const cardBg = isDark ? '#1E293B' : '#F8FAFC';
  const borderCol = isDark ? '#334155' : '#E2E8F0';
  const textTitle = isDark ? '#F1F5F9' : '#0F172A';

  const vmName = targetNode?.label || targetNode?.name || t('Instance');
  const networkType = network?.['provider:network_type'];
  const segmentId = network?.['provider:segmentation_id'];
  const routerName = tracedData?.routerNode?.label || tracedData?.routerNode?.name;
  const failed = testResult && testResult.verdict !== 'allowed';

  const sourceTag = {
    nova: { color: 'cyan', text: t('Nova diagnostics') },
    prometheus: { color: 'cyan', text: 'Prometheus' },
    none: { color: 'orange', text: t('Telemetry unavailable') },
  }[telemetrySource];

  const metricCard = (label, value, color, footer) => (
    <Col span={6}>
      <div
        style={{
          background: isDark ? '#0F172A' : '#FFFFFF',
          padding: '10px 14px',
          borderRadius: 8,
          border: `1px solid ${borderCol}`,
          height: '100%',
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--sk-text-tertiary)' }}>{label}</div>
        <div className="font-mono" style={{ fontSize: 20, fontWeight: 800, color, marginTop: 4 }}>
          {value}
        </div>
        {[].concat(footer).map((line, i) => (
          <div
            key={i}
            style={{ fontSize: 11, color: 'var(--sk-text-tertiary)', marginTop: i ? 2 : 6, fontWeight: 500 }}
          >
            {line}
          </div>
        ))}
      </div>
    </Col>
  );

  const telemetryFooter =
    telemetrySource === 'nova'
      ? t('Nova diagnostics counters')
      : telemetrySource === 'prometheus'
        ? t('Prometheus libvirt metrics')
        : telemetrySource === 'none'
          ? t('No telemetry source')
          : t('Loading...');

  // Nova: current rate needs two samples, so also show the average since boot and the totals
  const rateFooter = (dir) => {
    if (telemetrySource !== 'nova') return telemetryFooter;
    const rate = metrics[`${dir}Bps`];
    return [
      `${rate == null ? `${t('Measuring...')} · ` : ''}${t('Avg since boot')} ${formatRate(metrics[`${dir}AvgBps`])}`,
      t('Total {bytes} · {packets} packets', {
        bytes: formatBytes(metrics[`${dir}Bytes`]),
        packets: formatCount(metrics[`${dir}Packets`]),
      }),
    ];
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={880}
      style={{ top: 24 }}
      title={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: 28 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ThunderboltOutlined style={{ color: '#0068FF', fontSize: 20 }} />
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: textTitle }}>
                {t('Packet Path Tracing & Bandwidth Probe')}
              </div>
              <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--sk-text-tertiary)' }}>
                {t('Target')}: <span style={{ fontWeight: 600 }}>{vmName}</span> ({fixedIp || '—'})
                {fip && (
                  <Tag color="orange" style={{ marginLeft: 8, fontWeight: 700 }}>
                    🌐 {fip}
                  </Tag>
                )}
                {sourceTag && (
                  <Tag color={sourceTag.color} style={{ marginLeft: 6, fontWeight: 700 }}>
                    {sourceTag.text}
                  </Tag>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11.5, color: liveStream ? '#10B981' : '#94A3B8', fontWeight: 600 }}>
              ● {liveStream ? `LIVE (${LIVE_INTERVAL_MS / 1000}s)` : 'PAUSED'}
            </span>
            <Switch size="small" checked={liveStream} onChange={(val) => setLiveStream(val)} />
          </div>
        </div>
      }
    >
      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* ================= SECTION 1: INTERFACE TELEMETRY ================= */}
        <div style={{ background: cardBg, border: `1px solid ${borderCol}`, borderRadius: 10, padding: '14px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <DashboardOutlined style={{ color: '#0068FF', fontSize: 16 }} />
              <span style={{ fontSize: 14, fontWeight: 700, color: textTitle }}>{t('Interface Telemetry')}</span>
              <span className="font-mono" style={{ fontSize: 11, color: 'var(--sk-text-tertiary)', marginLeft: 6 }}>
                seq={probeSeq} · {lastProbeTime}
              </span>
            </div>

            <Button
              type="primary"
              size="small"
              icon={<ReloadOutlined spin={testing} />}
              loading={testing}
              onClick={handleRunProbe}
              style={{ borderRadius: 6, fontWeight: 600, background: '#0068FF' }}
            >
              {t('Refresh Telemetry')}
            </Button>
          </div>

          <Row gutter={[12, 12]}>
            {metricCard(t('Download (Rx Rate)'), formatRate(metrics.rxBps), '#0D9488', rateFooter('rx'))}
            {metricCard(t('Upload (Tx Rate)'), formatRate(metrics.txBps), '#0068FF', rateFooter('tx'))}
            {metricCard(
              t('Dropped Packets (Rx / Tx)'),
              metrics.rxDrop == null && metrics.txDrop == null
                ? '—'
                : `${show(metrics.rxDrop)} / ${show(metrics.txDrop)}`,
              '#D97706',
              telemetrySource === 'nova'
                ? [
                    t('Errors {rx} / {tx}', { rx: show(metrics.rxErrors), tx: show(metrics.txErrors) }),
                    t('Rx loss {pct}%', { pct: +(lossPercent(metrics) ?? 0).toFixed(3) }),
                  ]
                : t('Nova diagnostics only')
            )}
            {metricCard(
              t('Network MTU'),
              show(network?.mtu, ' B'),
              '#8B5CF6',
              [network?.name, networkType && String(networkType).toUpperCase()].filter(Boolean).join(' · ') || '—'
            )}
          </Row>
        </div>

        {/* ================= SECTION 2: LOGICAL PATH ================= */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: textTitle }}>
              {t('End-to-End Hop-by-Hop Packet Traversal')}
            </div>
            {isTestingTraversal && (
              <Tag color="processing" icon={<LoadingOutlined />} style={{ fontWeight: 600 }}>
                {t('Evaluating hop {step} of 5...', { step: traversalStep || 1 })}
              </Tag>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <HopCard
              index={1}
              icon={<GlobalOutlined style={{ color: '#2563EB' }} />}
              title={t('External Gateway')}
              desc={
                fip
                  ? t('Floating IP DNAT Translation: {fip} ➔ {fixedIp}', { fip, fixedIp: fixedIp || '—' })
                  : t('No floating IP: reachable only from routed or provider networks')
              }
              tag={fip ? 'DNAT' : 'NO FIP'}
              tagColor={fip ? 'orange' : 'default'}
              isCurrentStep={traversalStep === 1}
              isDark={isDark}
            />

            <HopCard
              index={2}
              icon={<CompassOutlined style={{ color: 'var(--sk-text)' }} />}
              title={t('Virtual Router (L3)')}
              desc={routerName ? t('Router: {name}', { name: routerName }) : t('L3 forwarding and SNAT/DNAT')}
              tag="ROUTED"
              tagColor="cyan"
              isCurrentStep={traversalStep === 2}
              isDark={isDark}
            />

            <HopCard
              index={3}
              icon={<NodeIndexOutlined style={{ color: '#0D9488' }} />}
              title={t('Tenant Network (L2)')}
              desc={
                network
                  ? [network.name || network.id, segmentId != null && `${t('Segmentation ID')} ${segmentId}`]
                      .filter(Boolean)
                      .join(' · ')
                  : '—'
              }
              tag={networkType ? String(networkType).toUpperCase() : 'L2'}
              tagColor="green"
              meta={network?.mtu ? `MTU ${network.mtu}` : null}
              isCurrentStep={traversalStep === 3}
              isDark={isDark}
            />

            <HopCard
              index={4}
              icon={<SafetyCertificateOutlined style={{ color: '#D97706' }} />}
              title={t('Security Group Stateful Firewall (Conntrack)')}
              desc={
                probePort?.port_security_enabled === false
                  ? t('Port security disabled')
                  : t('Stateful packet inspection. Groups: {sgs}', {
                      sgs: displayGroups.map((s) => s.name).join(', ') || '—',
                    })
              }
              tag={
                isTestingTraversal && traversalStep === 4
                  ? 'INSPECTING...'
                  : testResult
                    ? { allowed: 'PASSED', blocked: 'DROPPED', unknown: 'UNKNOWN' }[testResult.verdict]
                    : 'READY'
              }
              tagColor={
                isTestingTraversal && traversalStep === 4
                  ? 'processing'
                  : testResult
                    ? { allowed: 'green', blocked: 'red', unknown: 'orange' }[testResult.verdict]
                    : 'default'
              }
              meta={probePort ? t('{count} ingress rules', { count: ingressRuleCount }) : null}
              isCurrentStep={traversalStep === 4}
              isFailed={failed}
              isDark={isDark}
            />

            <HopCard
              index={5}
              icon={<CloudServerOutlined style={{ color: '#10B981' }} />}
              title={t('Instance Port (vNIC)')}
              desc={t('IP {ip}, MAC {mac}, status {status}', {
                ip: fixedIp || '—',
                mac: probePort?.mac_address || '—',
                status: probePort?.status || '—',
              })}
              tag={
                isTestingTraversal && traversalStep === 5
                  ? 'DELIVERING...'
                  : testResult
                    ? testResult.verdict === 'allowed'
                      ? 'REACHABLE'
                      : 'UNREACHABLE'
                    : 'LISTENING'
              }
              tagColor={
                isTestingTraversal && traversalStep === 5
                  ? 'processing'
                  : testResult?.verdict === 'allowed'
                    ? 'green'
                    : 'default'
              }
              isCurrentStep={traversalStep === 5}
              isFailed={failed}
              isDark={isDark}
            />
          </div>
        </div>

        {/* ================= SECTION 3: SECURITY GROUP CHECK ================= */}
        <div style={{ background: cardBg, border: `1px solid ${borderCol}`, borderRadius: 10, padding: '14px 18px' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: textTitle, marginBottom: 8 }}>
            <SafetyCertificateOutlined style={{ color: '#0068FF', marginRight: 8 }} />
            {t('Interactive Port Reachability & Security Group Checker')}
          </div>
          <div style={{ fontSize: 12, color: 'var(--sk-text-tertiary)', marginBottom: 12 }}>
            {t('Static check of the security group rules on the instance port. No packet is sent.')}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Radio.Group
              value={protocol}
              onChange={(e) => {
                setProtocol(e.target.value);
                executeTraversalTest(testPort, e.target.value, false);
              }}
              buttonStyle="solid"
              size="middle"
              disabled={isTestingTraversal}
            >
              <Radio.Button value="tcp">TCP</Radio.Button>
              <Radio.Button value="udp">UDP</Radio.Button>
              <Radio.Button value="icmp">ICMP (Ping)</Radio.Button>
            </Radio.Group>

            {protocol !== 'icmp' && (
              <InputNumber
                min={1}
                max={65535}
                value={testPort}
                onChange={(val) => {
                  setTestPort(val || 80);
                }}
                disabled={isTestingTraversal}
                style={{ width: 110, borderRadius: 6 }}
                addonBefore="Port"
              />
            )}

            {protocol !== 'icmp' && (
              <Space size={6}>
                {[22, 80, 443, 3389, 8080].map((p) => (
                  <Button
                    key={p}
                    size="small"
                    disabled={isTestingTraversal}
                    onClick={() => {
                      setTestPort(p);
                      executeTraversalTest(p, protocol, true);
                    }}
                    type={testPort === p ? 'primary' : 'default'}
                    style={{ borderRadius: 6, fontSize: 12 }}
                  >
                    {p === 22
                      ? '22 (SSH)'
                      : p === 80
                        ? '80 (HTTP)'
                        : p === 443
                          ? '443 (HTTPS)'
                          : p === 3389
                            ? '3389 (RDP)'
                            : p}
                  </Button>
                ))}
              </Space>
            )}

            <Button
              type="primary"
              loading={isTestingTraversal}
              icon={isTestingTraversal ? <LoadingOutlined /> : <ThunderboltOutlined />}
              onClick={() => executeTraversalTest(testPort, protocol, true)}
              style={{ borderRadius: 6, fontWeight: 600, background: '#0D9488', borderColor: '#0D9488' }}
            >
              {isTestingTraversal ? t('Checking...') : t('Check Security Groups')}
            </Button>
          </div>

          {testResult && <ResultAlert verdict={testResult.verdict} text={testResult.message} isDark={isDark} />}
        </div>
      </div>
    </Modal>
  );
}

const VERDICT_STYLE = {
  allowed: {
    icon: CheckCircleFilled,
    accent: '#10B981',
    bg: '#ECFDF5',
    bgDark: 'rgba(16, 185, 129, 0.15)',
    fg: '#065F46',
    fgDark: '#34D399',
  },
  blocked: {
    icon: CloseCircleFilled,
    accent: '#EF4444',
    bg: '#FEF2F2',
    bgDark: 'rgba(239, 68, 68, 0.15)',
    fg: '#991B1B',
    fgDark: '#F87171',
  },
  unknown: {
    icon: QuestionCircleFilled,
    accent: '#F59E0B',
    bg: '#FFFBEB',
    bgDark: 'rgba(245, 158, 11, 0.15)',
    fg: '#92400E',
    fgDark: '#FBBF24',
  },
};

function ResultAlert({ verdict, text, isDark }) {
  const s = VERDICT_STYLE[verdict] || VERDICT_STYLE.unknown;
  const Icon = s.icon;
  return (
    <div
      style={{
        marginTop: 14,
        padding: '10px 14px',
        borderRadius: 8,
        background: isDark ? s.bgDark : s.bg,
        border: `1px solid ${s.accent}`,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <Icon style={{ color: s.accent, fontSize: 18 }} />
      <div style={{ fontSize: 12.5, fontWeight: 600, color: isDark ? s.fgDark : s.fg }}>{text}</div>
    </div>
  );
}

function HopCard({
  index,
  icon,
  title,
  desc,
  tag,
  tagColor,
  meta,
  isCurrentStep = false,
  isFailed = false,
  isDark = false,
}) {
  const dimmed = isFailed && index === 5;
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '9px 14px',
        borderRadius: 8,
        background: isCurrentStep
          ? isDark
            ? 'rgba(0, 104, 255, 0.2)'
            : '#EFF6FF'
          : dimmed
            ? isDark
              ? 'rgba(239, 68, 68, 0.08)'
              : '#FFF5F5'
            : isDark
              ? '#1E293B'
              : '#FFFFFF',
        border: isCurrentStep
          ? '1.5px solid #0068FF'
          : dimmed
            ? '1px dashed #FCA5A5'
            : `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
        boxShadow: isCurrentStep ? '0 0 12px rgba(0, 104, 255, 0.35)' : undefined,
        transition: 'all 0.2s ease',
        opacity: dimmed ? 0.6 : 1,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: '50%',
            background: isCurrentStep ? '#0068FF' : isDark ? '#334155' : '#EEF2F6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 11,
            fontWeight: 800,
            color: isCurrentStep ? '#FFFFFF' : '#64748B',
            transition: 'all 0.2s ease',
          }}
        >
          {isCurrentStep ? <LoadingOutlined spin /> : index}
        </div>
        <div style={{ fontSize: 16 }}>{icon}</div>
        <div>
          <div
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: isCurrentStep ? '#0068FF' : isDark ? '#F8FAFC' : '#0F172A',
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--sk-text-tertiary)' }}>{desc}</div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {meta && (
          <div className="font-mono" style={{ fontSize: 11, color: '#94A3B8', textAlign: 'right' }}>
            {meta}
          </div>
        )}
        <Tag color={tagColor} style={{ fontWeight: 700, fontSize: 11, margin: 0 }}>
          {tag}
        </Tag>
      </div>
    </div>
  );
}
