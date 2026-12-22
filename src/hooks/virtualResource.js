/**
 * Capacity and usage of one hypervisor for the admin overview "Virtual Resources Used".
 *
 * Placement is the scheduler's own view, so it wins over the hypervisor fields when it answers:
 *   capacity = (total - reserved) * allocation_ratio   (reserved = what the host keeps for its OS)
 *   used     = the placement usages (allocations of instances, also during resize/migration)
 * Without placement (or for ironic nodes) the hypervisor fields are kept as they are (legacy).
 */
const num = (v) => (typeof v === 'number' && !Number.isNaN(v) ? v : 0);

/** Schedulable amount of one inventory record, or undefined when there is none */
export const inventoryCapacity = (inv) => {
  if (!inv || typeof inv.total !== 'number') return undefined;
  return Math.max(0, inv.total - num(inv.reserved)) * (num(inv.allocation_ratio) || 1);
};

const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

/**
 * @param hv          hypervisor from os-hypervisors/detail
 * @param inventories placement `inventories` map ({ VCPU: {...}, MEMORY_MB: {...} }) or null
 * @param usages      placement `usages` map ({ VCPU: 4, MEMORY_MB: 2048 }) or null
 * @returns {{vcpus, vcpus_used, memory_mb, memory_mb_used, local_gb, local_gb_used}} (memory in MiB)
 */
export function hostResources(hv = {}, inventories = null, usages = null) {
  const out = {
    vcpus: num(hv.vcpus),
    vcpus_used: num(hv.vcpus_used),
    memory_mb: num(hv.memory_mb),
    memory_mb_used: num(hv.memory_mb_used),
    local_gb: typeof hv.local_gb === 'number' ? hv.local_gb : undefined,
    local_gb_used: typeof hv.local_gb_used === 'number' ? hv.local_gb_used : undefined,
  };
  if (hv.hypervisor_type === 'ironic' || !inventories) return out;

  const vcpu = inventoryCapacity(inventories.VCPU);
  const pcpu = inventoryCapacity(inventories.PCPU);
  if (vcpu !== undefined || pcpu !== undefined) out.vcpus = (vcpu || 0) + (pcpu || 0);
  const memory = inventoryCapacity(inventories.MEMORY_MB);
  if (memory !== undefined) out.memory_mb = memory;
  const disk = inventoryCapacity(inventories.DISK_GB);
  if (disk !== undefined) out.local_gb = disk;

  if (usages) {
    if (has(usages, 'VCPU') || has(usages, 'PCPU')) out.vcpus_used = num(usages.VCPU) + num(usages.PCPU);
    if (has(usages, 'MEMORY_MB')) out.memory_mb_used = num(usages.MEMORY_MB);
    if (has(usages, 'DISK_GB')) out.local_gb_used = num(usages.DISK_GB);
  }
  return out;
}

/** Placement resource classes behind each circle of the overview */
export const RESOURCE_CLASSES = { cpu: ['VCPU', 'PCPU'], mem: ['MEMORY_MB'], disk: ['DISK_GB'] };

/**
 * How the capacity of one hypervisor is reached, per circle: one row per placement resource class with the
 * physical total, the host reserve, the overcommit ratio, the resulting capacity and the placement usage.
 * Returns null when placement gave nothing for this host (ironic, no endpoint, failed call).
 */
export function hostBreakdown(hv = {}, inventories = null, usages = null) {
  if (hv.hypervisor_type === 'ironic' || !inventories) return null;
  const rows = {};
  Object.entries(RESOURCE_CLASSES).forEach(([key, classes]) => {
    rows[key] = classes
      .filter((rc) => typeof inventories[rc]?.total === 'number')
      .map((rc) => ({
        host: hv.hypervisor_hostname || hv.id,
        resourceClass: rc,
        total: inventories[rc].total,
        reserved: num(inventories[rc].reserved),
        ratio: num(inventories[rc].allocation_ratio) || 1,
        capacity: inventoryCapacity(inventories[rc]),
        used: has(usages, rc) ? num(usages[rc]) : undefined,
      }));
  });
  return rows;
}

/** Totals of breakdown rows, with the distinct ratios (one value when every host uses the same) */
export function summarizeBreakdown(rows = []) {
  const sum = (field) => rows.reduce((acc, row) => acc + num(row[field]), 0);
  return {
    total: sum('total'),
    reserved: sum('reserved'),
    capacity: sum('capacity'),
    ratios: [...new Set(rows.map((row) => row.ratio))].sort((a, b) => a - b),
  };
}
