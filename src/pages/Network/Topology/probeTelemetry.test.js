import { describe, expect, it } from 'vitest';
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

// nic_details of a real lab instance (Nova diagnostics, libvirt / qemu)
const diagnostics = {
  uptime: 4267289,
  nic_details: [
    {
      mac_address: 'fa:16:3e:0e:e1:7d',
      rx_octets: 988373808,
      rx_errors: 0,
      rx_drop: 0,
      rx_packets: 6465512,
      rx_rate: null,
      tx_octets: 9938172,
      tx_errors: 0,
      tx_drop: 0,
      tx_packets: 132077,
      tx_rate: null,
    },
  ],
};

describe('nic counters', () => {
  it('picks the NIC by MAC and reads its counters', () => {
    const c = nicCounters(pickNic(diagnostics, 'fa:16:3e:0e:e1:7d'));
    expect(c).toMatchObject({ rxBytes: 988373808, txBytes: 9938172, rxPackets: 6465512, rxDrop: 0, txErrors: 0 });
  });

  it('falls back to the first NIC and handles missing details', () => {
    expect(pickNic(diagnostics, 'fa:16:3e:00:00:00').mac_address).toBe('fa:16:3e:0e:e1:7d');
    expect(pickNic({}, 'x')).toBeNull();
    expect(nicCounters({}).rxBytes).toBeNull();
  });
});

describe('rates', () => {
  it('computes bps between two samples', () => {
    expect(bpsBetween(1_000_000 + 2_500, 1_000_000, 5)).toBe(4000);
  });

  it('needs a previous sample and a usable interval', () => {
    expect(bpsBetween(10, null, 5)).toBeNull();
    expect(bpsBetween(10, 5, 0.2)).toBeNull();
  });

  it('ignores a counter reset', () => {
    expect(bpsBetween(100, 5000, 5)).toBeNull();
  });

  it('reports the idle lab VM as a few Kbps, not 0', () => {
    const c = nicCounters(diagnostics.nic_details[0]);
    expect(formatRate(averageBps(c.rxBytes, diagnostics.uptime))).toBe('1.9 Kbps');
    expect(formatRate(averageBps(c.txBytes, diagnostics.uptime))).toBe('19 bps');
  });

  it('formats every unit', () => {
    expect(formatRate(null)).toBe('—');
    expect(formatRate(0)).toBe('0 bps');
    expect(formatRate(12_400_000)).toBe('12.4 Mbps');
    expect(formatRate(1_250_000_000)).toBe('1.25 Gbps');
  });
});

describe('totals', () => {
  it('formats bytes and packet counts', () => {
    expect(formatBytes(988373808)).toBe('942.6 MiB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatCount(6465512)).toBe('6.47M');
  });

  it('computes Rx loss', () => {
    expect(lossPercent({ rxDrop: 0, rxPackets: 6465512 })).toBe(0);
    expect(lossPercent({ rxDrop: 10, rxPackets: 990 })).toBe(1);
    expect(lossPercent({ rxDrop: null, rxPackets: 5 })).toBeNull();
  });
});
