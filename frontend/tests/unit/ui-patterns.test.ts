import { describe, expect, it } from 'vitest';
import { resolveTheme } from '@/app/theme';
import { computeScrollProgress } from '@/components/BackToTop';
import { formatBadgeCount } from '@/components/Badge';
import { middleTruncate } from '@/components/Truncate';

describe('middleTruncate', () => {
  it('leaves short strings untouched', () => {
    expect(middleTruncate('labels.pdf', 28)).toBe('labels.pdf');
  });

  it('preserves file extensions while shortening the middle', () => {
    const out = middleTruncate('very-long-filename-2026-annual-report.pdf', 25);
    expect(out.length).toBeLessThanOrEqual(25);
    expect(out).toContain('...');
    expect(out.endsWith('.pdf')).toBe(true);
    expect(out).toMatch(/^very-long/);
  });

  it('handles strings without extensions', () => {
    const out = middleTruncate('abcdefghijklmnopqrstuvwxyz0123456789', 16);
    expect(out.length).toBe(16);
    expect(out).toContain('...');
  });

  it('handles very small maxLength values', () => {
    expect(middleTruncate('abcdef', 5)).toBe('ab...');
  });
});

describe('formatBadgeCount', () => {
  it('hides zero and negative counts', () => {
    expect(formatBadgeCount(0)).toBe('');
    expect(formatBadgeCount(-3)).toBe('');
  });

  it('caps counts above 99 to 99+', () => {
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(99)).toBe('99');
    expect(formatBadgeCount(100)).toBe('99+');
    expect(formatBadgeCount(999)).toBe('99+');
  });
});

describe('computeScrollProgress', () => {
  it('returns 0 for non-scrollable documents', () => {
    expect(computeScrollProgress(0, 800, 900)).toBe(0);
    expect(computeScrollProgress(100, 900, 900)).toBe(0);
  });

  it('computes clamped progress across the scroll range', () => {
    expect(computeScrollProgress(-20, 2000, 1000)).toBe(0);
    expect(computeScrollProgress(500, 2000, 1000)).toBeCloseTo(0.5);
    expect(computeScrollProgress(1400, 2000, 1000)).toBe(1);
  });
});

describe('resolveTheme', () => {
  it('respects explicit light and dark preferences', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('follows the system preference when set to system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});
