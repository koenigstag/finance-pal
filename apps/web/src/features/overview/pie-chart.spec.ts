import { describe, expect, it } from 'vitest';
import type { OverviewRow } from './overview-model';
import { pieSegments, readoutPlacement, sectorPath, type PieSegment } from './pie-chart';

const row = (key: string, total: string): OverviewRow => ({ key, source: { kind: 'none' }, total, share: 0 });
const TURN = 2 * Math.PI;

describe('pieSegments', () => {
  it('goes round from twelve o’clock in the rows’ order, each as wide as its share, and closes the ring', () => {
    const segments = pieSegments([row('rent', '600.00'), row('food', '300.00'), row('bus', '100.00')]);

    expect(segments.map((segment) => segment.row.key)).toEqual(['rent', 'food', 'bus']);
    expect(segments[0].start).toBe(0);
    expect(segments[0].end).toBeCloseTo(TURN * 0.6);
    expect(segments[1].start).toBe(segments[0].end);
    expect(segments[1].end).toBeCloseTo(TURN * 0.9);
    expect(segments[2].end).toBe(TURN);
  });

  it('gives nothing to what came to nothing', () => {
    expect(pieSegments([row('rent', '600.00'), row('refund', '0.00')]).map((segment) => segment.row.key)).toEqual(['rent']);
    expect(pieSegments([row('refund', '0.00')])).toEqual([]);
  });
});

describe('sectorPath', () => {
  it('outlines a slice: along the outside, in, and back along the inside', () => {
    expect(sectorPath(100, 100, 60, 90, 0, Math.PI / 2)).toBe(
      'M 100 10 A 90 90 0 0 1 190 100 L 160 100 A 60 60 0 0 0 100 40 Z',
    );
  });

  it('takes the long way round for a slice of more than half', () => {
    expect(sectorPath(100, 100, 60, 90, 0, Math.PI * 1.5)).toContain('A 90 90 0 1 1 10 100');
  });

  it('draws a whole ring as two circles, the hole left out', () => {
    const path = sectorPath(100, 100, 60, 90, 0, TURN);

    expect(path.match(/M /g)).toHaveLength(2);
    expect(path).toContain('A 90 90 0 1 1 100 190');
    expect(path).toContain('A 60 60 0 1 0 100 160');
  });
});

describe('readoutPlacement', () => {
  const segment = (start: number, end: number): PieSegment => ({ row: row('rent', '1.00'), start, end });

  it('puts it beside the ring, on the side of the segment, where there is room', () => {
    // Around three o'clock, in a wide chart: right of the ring, which ends 94 past the middle.
    const right = readoutPlacement(segment(Math.PI / 4, (Math.PI * 3) / 4), 800);
    expect(right.left).toBeGreaterThan(400 + 94);
    // Around nine o'clock: its right edge left of the ring.
    const left = readoutPlacement(segment((Math.PI * 5) / 4, (Math.PI * 7) / 4), 800);
    expect(Number(left.left) + Number(left.width)).toBeLessThan(400 - 94);
  });

  it('keeps it inside a narrow chart', () => {
    for (const middle of [0.3, 1.5, 2.5, 3.5, 4.7, 6]) {
      const placed = readoutPlacement(segment(middle - 0.1, middle + 0.1), 320);
      expect(placed.left).toBeGreaterThanOrEqual(0);
      expect(Number(placed.left) + Number(placed.width)).toBeLessThanOrEqual(320);
    }
  });

  it('hangs it from a segment in the upper half and stands it on one in the lower', () => {
    expect(readoutPlacement(segment(0, 0.4), 800)).toHaveProperty('top');
    expect(readoutPlacement(segment(Math.PI - 0.2, Math.PI + 0.2), 800)).toHaveProperty('bottom');
  });
});
