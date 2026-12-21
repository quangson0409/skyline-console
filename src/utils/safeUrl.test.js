import { describe, expect, it } from 'vitest';
import { safeExternalUrl } from './safeUrl';

const BASE = 'https://console.example.com';

describe('safeExternalUrl', () => {
  it('keeps http and https URLs', () => {
    expect(safeExternalUrl('https://vnc.example.com:6080/vnc_auto.html?token=abc', BASE)).toBe(
      'https://vnc.example.com:6080/vnc_auto.html?token=abc'
    );
    expect(safeExternalUrl('http://10.0.0.1:6080/vnc_lite.html', BASE)).toBe('http://10.0.0.1:6080/vnc_lite.html');
  });

  it('resolves relative URLs against the base', () => {
    expect(safeExternalUrl('/compute/instance/detail/1?tab=console', BASE)).toBe(
      'https://console.example.com/compute/instance/detail/1?tab=console'
    );
  });

  it('rejects script and other schemes', () => {
    expect(safeExternalUrl('javascript:alert(1)', BASE)).toBeNull();
    expect(safeExternalUrl(' JavaScript:alert(1)', BASE)).toBeNull();
    expect(safeExternalUrl('java\tscript:alert(1)', BASE)).toBeNull();
    expect(safeExternalUrl('data:text/html,<script>alert(1)</script>', BASE)).toBeNull();
    expect(safeExternalUrl('vbscript:msgbox(1)', BASE)).toBeNull();
    expect(safeExternalUrl('file:///etc/passwd', BASE)).toBeNull();
  });

  it('rejects empty and non-string values', () => {
    expect(safeExternalUrl('', BASE)).toBeNull();
    expect(safeExternalUrl('   ', BASE)).toBeNull();
    expect(safeExternalUrl(undefined, BASE)).toBeNull();
    expect(safeExternalUrl(null, BASE)).toBeNull();
    expect(safeExternalUrl({}, BASE)).toBeNull();
  });

  it('rejects a relative URL when there is no base', () => {
    expect(safeExternalUrl('/foo', '')).toBeNull();
  });
});
