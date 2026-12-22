import { describe, it, expect } from 'vitest';
import { hostBreakdown, hostResources, inventoryCapacity, summarizeBreakdown } from './virtualResource';

// lab-compute-01 as placement and nova 2.79 report it
const hv = { hypervisor_type: 'QEMU', vcpus: 16, vcpus_used: 18, memory_mb: 62247, memory_mb_used: 20992 };
const inventories = {
  VCPU: { total: 16, reserved: 0, allocation_ratio: 4.0 },
  MEMORY_MB: { total: 62247, reserved: 512, allocation_ratio: 1.0 },
  DISK_GB: { total: 3299, reserved: 0, allocation_ratio: 1.0 },
};
const usages = { VCPU: 20, MEMORY_MB: 22528, DISK_GB: 60 };

describe('inventoryCapacity', () => {
  it('removes the host reserve, then applies the overcommit ratio', () => {
    expect(inventoryCapacity({ total: 16, reserved: 2, allocation_ratio: 4 })).toBe(56);
    expect(inventoryCapacity({ total: 100, reserved: 0 })).toBe(100);
    expect(inventoryCapacity({ total: 4, reserved: 8, allocation_ratio: 2 })).toBe(0);
    expect(inventoryCapacity(undefined)).toBeUndefined();
  });
});

describe('hostResources', () => {
  it('uses placement capacity and usages when placement answers', () => {
    expect(hostResources(hv, inventories, usages)).toEqual({
      vcpus: 64,
      vcpus_used: 20,
      memory_mb: 61735,
      memory_mb_used: 22528,
      local_gb: 3299,
      local_gb_used: 60,
    });
  });

  it('adds dedicated PCPU to shared VCPU', () => {
    const inv = { ...inventories, PCPU: { total: 4, reserved: 0, allocation_ratio: 1 } };
    expect(hostResources(hv, inv, { VCPU: 2, PCPU: 1 }).vcpus).toBe(68);
    expect(hostResources(hv, inv, { VCPU: 2, PCPU: 1 }).vcpus_used).toBe(3);
  });

  it('keeps the hypervisor fields without placement or for ironic', () => {
    expect(hostResources(hv, null, null)).toMatchObject({ vcpus: 16, vcpus_used: 18, memory_mb: 62247 });
    expect(hostResources({ ...hv, hypervisor_type: 'ironic' }, inventories, usages).vcpus).toBe(16);
  });

  it('keeps hypervisor usage when placement usages failed', () => {
    expect(hostResources(hv, inventories, null)).toMatchObject({ vcpus: 64, vcpus_used: 18 });
  });
});

describe('hostBreakdown / summarizeBreakdown', () => {
  it('explains the capacity of each host and the totals', () => {
    const rows = hostBreakdown({ ...hv, hypervisor_hostname: 'lab-compute-01' }, inventories, usages);
    expect(rows.cpu).toEqual([
      { host: 'lab-compute-01', resourceClass: 'VCPU', total: 16, reserved: 0, ratio: 4, capacity: 64, used: 20 },
    ]);
    expect(rows.mem[0]).toMatchObject({ total: 62247, reserved: 512, ratio: 1, capacity: 61735 });
    const other = { ...rows.cpu[0], host: 'c2', ratio: 2, capacity: 32 };
    expect(summarizeBreakdown([rows.cpu[0], other])).toEqual({ total: 32, reserved: 0, capacity: 96, ratios: [2, 4] });
  });

  it('has nothing to explain without placement', () => {
    expect(hostBreakdown(hv, null, null)).toBeNull();
    expect(hostBreakdown({ ...hv, hypervisor_type: 'ironic' }, inventories, usages)).toBeNull();
  });
});
