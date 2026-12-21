import { describe, expect, it } from 'vitest';
import { escapeRegex, flattenMenu, isIpLike, isUuid, pushRecent, scoreItem, searchItems } from './commandSearch';

const sourceMenu = [
  { key: '/base/overview', path: '/base/overview', label: 'Home' },
  {
    key: 'compute',
    label: 'Compute',
    children: [
      { key: '/compute/instance', path: '/compute/instance', label: 'Instances' },
      { key: '/compute/keypair', path: '/compute/keypair', label: 'Key Pairs' },
    ],
  },
  {
    key: 'storage',
    label: 'Storage',
    children: [{ key: '/storage/volume', path: '/storage/volume', label: 'Volumes' }],
  },
];
const vi = {
  Home: 'Trang chủ',
  Compute: 'Tính toán',
  Instances: 'Máy ảo',
  'Key Pairs': 'Cặp khóa',
  Storage: 'Lưu trữ',
  Volumes: 'Ổ đĩa',
};
const translate = (items) =>
  items.map((m) => ({ ...m, label: vi[m.label], children: m.children && translate(m.children) }));

describe('page index', () => {
  const pages = flattenMenu(translate(sourceMenu), sourceMenu);

  it('lists leaf pages with their group', () => {
    expect(pages.map((p) => p.path)).toEqual([
      '/base/overview',
      '/compute/instance',
      '/compute/keypair',
      '/storage/volume',
    ]);
    expect(pages[1]).toMatchObject({ title: 'Máy ảo', group: 'Tính toán', scope: 'project' });
  });

  it('finds a page by its translated name without diacritics', () => {
    expect(searchItems(pages, 'may ao')[0].path).toBe('/compute/instance');
    expect(searchItems(pages, 'khoa')[0].path).toBe('/compute/keypair');
  });

  it('finds a page by its English name and by its group', () => {
    expect(searchItems(pages, 'volume')[0].path).toBe('/storage/volume');
    expect(searchItems(pages, 'compute key')[0].path).toBe('/compute/keypair');
  });

  it('ranks a title prefix above a keyword match', () => {
    const items = [
      { title: 'Ports', group: 'Network', keywords: '' },
      { title: 'Floating IPs', group: 'Network', keywords: 'port forwarding' },
    ];
    expect(searchItems(items, 'port')[0].title).toBe('Ports');
    expect(scoreItem(items[1], 'zzz')).toBe(0);
  });
});

describe('query classification', () => {
  it('detects UUIDs with or without dashes', () => {
    expect(isUuid('3f2b1c9e-8d7a-4c1b-9e2f-0a1b2c3d4e5f')).toBe(true);
    expect(isUuid('3f2b1c9e8d7a4c1b9e2f0a1b2c3d4e5f')).toBe(true);
    expect(isUuid('web-01')).toBe(false);
  });

  it('detects partial IPv4 and IPv6 addresses', () => {
    expect(isIpLike('192.168.10.')).toBe(true);
    expect(isIpLike('10.0.29.50')).toBe(true);
    expect(isIpLike('fd00::12')).toBe(true);
    expect(isIpLike('web')).toBe(false);
    expect(isIpLike('2024')).toBe(false);
  });

  it('escapes regex characters for the Nova name filter', () => {
    expect(escapeRegex('web.(1)')).toBe('web\\.\\(1\\)');
  });
});

describe('recent pages', () => {
  it('moves a page to the front, dedupes and caps the list', () => {
    expect(pushRecent(['/a', '/b', '/c'], '/b', 3)).toEqual(['/b', '/a', '/c']);
    expect(pushRecent(['/a', '/b', '/c'], '/d', 3)).toEqual(['/d', '/a', '/b']);
  });
});

describe('ranking ties', () => {
  it('prefers the shorter title when both start with the query', () => {
    const items = [
      { title: 'Volume Backups', group: 'Storage', keywords: '' },
      { title: 'Volumes', group: 'Storage', keywords: '' },
    ];
    expect(searchItems(items, 'volu')[0].title).toBe('Volumes');
  });
});
