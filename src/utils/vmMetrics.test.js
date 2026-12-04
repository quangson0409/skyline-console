import { describe, expect, it } from 'vitest';
import { createBuffer, diagRates, diskLagWindows, matchDisks, nicLabel, portForMac, portForTap } from './vmMetrics';

const nic = (over = {}) => ({
  mac_address: 'fa:16:3e:00:00:01',
  rx_octets: 0,
  rx_packets: 0,
  rx_errors: 0,
  rx_drop: 0,
  tx_octets: 0,
  tx_packets: 0,
  tx_errors: 0,
  tx_drop: 0,
  ...over,
});

const disk = (over = {}) => ({
  read_bytes: 0,
  read_requests: 0,
  write_bytes: 0,
  write_requests: 0,
  errors_count: 0,
  ...over,
});

const diag = (over = {}) => ({
  state: 'running',
  num_cpus: 1,
  cpu_details: [{ id: 0, time: 0, utilisation: null }],
  disk_details: [],
  nic_details: [],
  memory_details: { maximum: 2, used: 2 },
  ...over,
});

describe('vmMetrics', () => {
  it('diagRates computes CPU % from cpu_details time', () => {
    const one = diagRates(
      diag({ cpu_details: [{ id: 0, time: 1e9 }] }),
      diag({ cpu_details: [{ id: 0, time: 3.5e9 }] }),
      5
    );
    expect(one.cpuPercent).toBe(50);

    const two = diagRates(
      diag({
        num_cpus: 2,
        cpu_details: [
          { id: 0, time: 0 },
          { id: 1, time: 0 },
        ],
      }),
      diag({
        num_cpus: 2,
        cpu_details: [
          { id: 0, time: 2.5e9 },
          { id: 1, time: 2.5e9 },
        ],
      }),
      5
    );
    expect(two.cpuPercent).toBe(50);

    const over = diagRates(
      diag({ cpu_details: [{ id: 0, time: 0 }] }),
      diag({ cpu_details: [{ id: 0, time: 9e9 }] }),
      5
    );
    expect(over.cpuPercent).toBe(100);
  });

  it('diagRates computes per-disk bytes/s and IOPS', () => {
    const r = diagRates(
      diag({ disk_details: [disk({ read_bytes: 1000, read_requests: 10, write_bytes: 0, write_requests: 0 })] }),
      diag({
        disk_details: [disk({ read_bytes: 5_001_000, read_requests: 60, write_bytes: 2_500_000, write_requests: 25 })],
      }),
      5
    );
    expect(r.disks).toEqual([{ index: 0, readBps: 1_000_000, writeBps: 500_000, readIops: 10, writeIops: 5 }]);
  });

  it('diagRates computes per-NIC bits/s keyed by mac', () => {
    const r = diagRates(
      diag({ nic_details: [nic({ rx_octets: 0, tx_octets: 0, rx_packets: 0 })] }),
      diag({
        nic_details: [nic({ rx_octets: 625_000, tx_octets: 125_000, rx_packets: 500, rx_drop: 5, tx_errors: 10 })],
      }),
      5
    );
    expect(r.nics).toHaveLength(1);
    expect(r.nics[0]).toMatchObject({
      mac: 'fa:16:3e:00:00:01',
      rxBps: 1_000_000,
      txBps: 200_000,
      rxPps: 100,
      txPps: 0,
      rxDropPs: 1,
      txDropPs: 0,
      rxErrPs: 0,
      txErrPs: 2,
    });
  });

  it('skips a series whose counter went backwards', () => {
    const r = diagRates(
      diag({
        cpu_details: [{ id: 0, time: 9e9 }],
        disk_details: [disk({ read_bytes: 1000, write_bytes: 0 })],
        nic_details: [nic({ rx_octets: 1_000_000, tx_octets: 0, rx_packets: 0 })],
      }),
      diag({
        cpu_details: [{ id: 0, time: 1e9 }],
        disk_details: [disk({ read_bytes: 10, write_bytes: 500 })],
        nic_details: [nic({ rx_octets: 10, tx_octets: 625_000, rx_packets: 50 })],
      }),
      5
    );
    expect(r.cpuPercent).toBeNull();
    expect(r.disks[0].readBps).toBeNull();
    expect(r.disks[0].writeBps).toBe(100);
    expect(r.nics[0].rxBps).toBeNull();
    expect(r.nics[0].txBps).toBe(1_000_000);
    expect(r.nics[0].rxPps).toBe(10);
  });

  it('returns null without a previous sample', () => {
    expect(diagRates(null, diag(), 5)).toBeNull();
    expect(diagRates(undefined, diag(), 5)).toBeNull();
  });

  it('createBuffer keeps the last 120 samples', () => {
    const buf = createBuffer();
    for (let i = 0; i < 130; i += 1) buf.push(i);
    const pts = buf.points();
    expect(pts).toHaveLength(120);
    expect(pts[0]).toBe(10);
    expect(pts[119]).toBe(129);

    const small = createBuffer(3);
    [1, 2, 3, 4].forEach((v) => small.push(v));
    expect(small.points()).toEqual([2, 3, 4]);
  });

  it('matchDisks matches by cumulative totals', () => {
    const live = [disk({ read_bytes: 300, write_bytes: 0 }), disk({ read_bytes: 100, write_bytes: 0 })];
    const prom = [
      { device: 'vda', readBytes: 290, writeBytes: 0 },
      { device: 'hda', readBytes: 100, writeBytes: 0 },
    ];
    expect(matchDisks(live, prom, [20, 20])).toEqual(['vda', 'hda']);
  });

  it('matchDisks does not swap near-equal disks', () => {
    const MB = 1e6;
    // vda wrote 11 MB since the Prometheus scrape, so both totals fall under its live total.
    const live = [disk({ write_bytes: 1001 * MB }), disk({ write_bytes: 1000 * MB })];
    const prom = [
      { device: 'vda', readBytes: 0, writeBytes: 990 * MB },
      { device: 'vdb', readBytes: 0, writeBytes: 1000 * MB },
    ];
    expect(matchDisks(live, prom, [20 * MB, 1 * MB])).toEqual(['Disk 1', 'Disk 2']);
    // Without a lag window every lower total is a candidate: still no swap.
    expect(matchDisks(live, prom)).toEqual(['Disk 1', 'Disk 2']);
  });

  it('matchDisks treats equal totals (including zero) as ambiguous', () => {
    const live = [disk(), disk()];
    const prom = [
      { device: 'vdb', readBytes: 0, writeBytes: 0 },
      { device: 'hda', readBytes: 0, writeBytes: 0 },
    ];
    expect(matchDisks(live, prom, [1e6, 1e6])).toEqual(['Disk 1', 'Disk 2']);
  });

  it('matchDisks ignores candidates outside the lag window', () => {
    const live = [disk({ read_bytes: 300 })];
    const prom = [{ device: 'vda', readBytes: 100, writeBytes: 0 }];
    expect(matchDisks(live, prom, [50])).toEqual(['Disk 1']);
    expect(matchDisks(live, prom, [500])).toEqual(['vda']);
  });

  it('matchDisks labels only one-to-one candidates', () => {
    // A wide window gives disk 0 both devices, so hda is contested and neither disk is labelled.
    const live = [disk({ read_bytes: 300 }), disk({ read_bytes: 100 })];
    const prom = [
      { device: 'vda', readBytes: 290, writeBytes: 0 },
      { device: 'hda', readBytes: 100, writeBytes: 0 },
    ];
    expect(matchDisks(live, prom, [250, 20])).toEqual(['Disk 1', 'Disk 2']);
    expect(matchDisks(live, prom, [20, 250])).toEqual(['vda', 'hda']);
  });

  it('labels an unmatched disk Disk N', () => {
    const live = [disk({ read_bytes: 300, write_bytes: 0 }), disk({ read_bytes: 100, write_bytes: 0 })];
    const prom = [{ device: 'vda', readBytes: 290, writeBytes: 0 }];
    expect(matchDisks(live, prom)).toEqual(['vda', 'Disk 2']);
    expect(matchDisks(live, [])).toEqual(['Disk 1', 'Disk 2']);
  });

  it('diskLagWindows takes the peak read+write rate per disk times the lag, plus a floor', () => {
    const points = [
      {
        t: 1,
        disks: [
          { index: 0, readBps: 10, writeBps: 5 },
          { index: 1, readBps: null, writeBps: null },
        ],
      },
      {
        t: 2,
        disks: [
          { index: 0, readBps: 1, writeBps: 1 },
          { index: 1, readBps: 0, writeBps: 2 },
        ],
      },
    ];
    expect(diskLagWindows(points, 2, 100, 10)).toEqual([10 + 15 * 100, 10 + 2 * 100]);
    expect(diskLagWindows([], 2, 100, 10)).toEqual([10, 10]);
    expect(diskLagWindows(undefined, 0, 100, 10)).toEqual([]);
  });

  it('nicLabel shows port name, first fixed IP and network', () => {
    const addresses = {
      net1: [{ addr: '10.0.0.5', 'OS-EXT-IPS-MAC:mac_addr': 'FA:16:3E:00:00:01' }],
    };
    const port = {
      id: 'p1',
      name: 'web',
      mac_address: 'fa:16:3e:00:00:01',
      network_id: 'n-uuid',
      fixed_ips: [{ ip_address: '10.0.0.5' }],
    };
    expect(nicLabel(port, addresses, 'tapx')).toBe('web (10.0.0.5, net1)');
    expect(nicLabel({ ...port, name: '' }, addresses, 'tapx')).toBe('10.0.0.5 (net1)');
    // Network name unknown from the addresses: the network id is shown instead.
    expect(nicLabel(port, {}, 'tapx')).toBe('web (10.0.0.5, n-uuid)');
    expect(nicLabel({ id: 'p2', name: '', fixed_ips: [] }, {}, 'tapx')).toBe('p2');
    expect(nicLabel(null, addresses, 'tapx')).toBe('tapx');
  });

  it('portForTap maps tap926d25e7-59 to the port whose id starts with 926d25e7-59', () => {
    const ports = [{ id: '11111111-2222-3333-4444-555555555555' }, { id: '926d25e7-5900-4abc-8def-0123456789ab' }];
    expect(portForTap(ports, 'tap926d25e7-59')).toBe(ports[1]);
    expect(portForTap(ports, 'tapdeadbeef-00')).toBeNull();
    expect(portForTap(undefined, 'tap926d25e7-59')).toBeNull();
  });

  it('portForMac matches case-insensitively', () => {
    const ports = [{ id: 'a', mac_address: 'fa:16:3e:ab:cd:ef' }];
    expect(portForMac(ports, 'FA:16:3E:AB:CD:EF')).toBe(ports[0]);
    expect(portForMac(ports, 'fa:16:3e:00:00:00')).toBeNull();
    expect(portForMac(null, 'fa:16:3e:ab:cd:ef')).toBeNull();
  });
});
