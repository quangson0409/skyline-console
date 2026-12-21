import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
vi.mock('./client', () => ({ default: { get: (...args) => get(...args) } }));

const { getAllPages, getPage, pageParams, sortParams } = await import('./paging');

const next = (marker) => [{ rel: 'next', href: `http://x/v2.1/servers/detail?limit=2&marker=${marker}` }];

describe('getAllPages', () => {
  beforeEach(() => get.mockReset());

  it('follows rel=next links until the last page', async () => {
    get
      .mockResolvedValueOnce({ servers: [{ id: 1 }, { id: 2 }], servers_links: next(2) })
      .mockResolvedValueOnce({ servers: [{ id: 3 }, { id: 4 }], servers_links: next(4) })
      .mockResolvedValueOnce({ servers: [{ id: 5 }] });
    const res = await getAllPages('/servers/detail', { key: 'servers', params: { limit: 2 } });
    expect(res.servers.map((s) => s.id)).toEqual([1, 2, 3, 4, 5]);
    expect(get).toHaveBeenLastCalledWith('/servers/detail', { params: { limit: 2, marker: '4' } });
  });

  it('stops at maxPages', async () => {
    get.mockResolvedValue({ servers: [{ id: 1 }], servers_links: next(1) });
    await getAllPages('/servers/detail', { key: 'servers', maxPages: 3 });
    expect(get).toHaveBeenCalledTimes(3);
  });
});

describe('getPage', () => {
  beforeEach(() => get.mockReset());

  it('reads total and the next marker', async () => {
    get.mockResolvedValueOnce({ volumes: [{ id: 'a' }], count: 42, volumes_links: next('a') });
    expect(await getPage('/volumes', { key: 'volumes' })).toMatchObject({ total: 42, hasNext: true, marker: 'a' });
  });

  it('reads the watcher top-level `next` URL', async () => {
    get.mockResolvedValueOnce({
      action_plans: [{ uuid: 'p1' }],
      next: 'http://x/v1/action_plans/detail?limit=1&sort_key=created_at&sort_dir=desc&marker=p1',
    });
    expect(await getPage('/action_plans/detail', { key: 'action_plans' })).toMatchObject({
      hasNext: true,
      marker: 'p1',
    });
    get.mockResolvedValueOnce({ action_plans: [{ uuid: 'p2' }], next: null });
    expect((await getPage('/action_plans/detail', { key: 'action_plans' })).hasNext).toBe(false);
  });

  it('reads designate links.next', async () => {
    get.mockResolvedValueOnce({
      zones: [{ id: 'z' }],
      metadata: { total_count: 7 },
      links: { self: 'x', next: 'http://x/v2/zones?marker=z' },
    });
    expect(await getPage('/zones', { key: 'zones' })).toMatchObject({ total: 7, hasNext: true, marker: 'z' });
  });
});

describe('params helpers', () => {
  it('builds sort params per API style', () => {
    expect(sortParams('cinder', 'name', 'asc')).toEqual({ sort: 'name:asc' });
    expect(sortParams('skyline', 'name', 'desc')).toEqual({ sort_keys: 'name', sort_dirs: 'desc' });
    expect(sortParams('nova', 'name', 'asc')).toEqual({ sort_key: 'name', sort_dir: 'asc' });
    expect(sortParams('nova', null, 'asc')).toEqual({});
  });

  it('omits the marker on the first page', () => {
    expect(pageParams({ limit: 10 })).toEqual({ limit: 10 });
    expect(pageParams({ limit: 10, marker: 'm' })).toEqual({ limit: 10, marker: 'm' });
  });
});
