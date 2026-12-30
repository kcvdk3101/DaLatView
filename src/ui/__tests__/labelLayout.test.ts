import { describe, expect, it } from 'vitest';
import { ProjectedPinLabel } from '../../types';
import { computeProjectedPinLayout, LabelBox } from '../AppUI';

function makePin(overrides: Partial<ProjectedPinLabel> & { id: string }): ProjectedPinLabel {
  return {
    shortName: overrides.id,
    x: 500,
    y: 400,
    visible: true,
    category: 'visit',
    isHotel: false,
    stopIndex: null,
    isSelected: false,
    elevationM: 1500,
    distanceToCamera: 200,
    ...overrides,
  };
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

describe('computeProjectedPinLayout collision avoidance & priority', () => {
  it('ranks Hotel > selected (even out-of-route) > in-route 1..N > other pins', () => {
    const pins: ProjectedPinLabel[] = [
      makePin({ id: 'bg-near', distanceToCamera: 50 }),
      makePin({ id: 'stop-3', stopIndex: 3 }),
      makePin({ id: 'stop-1', stopIndex: 1 }),
      makePin({ id: 'selected-out', isSelected: true, stopIndex: null, distanceToCamera: 300 }),
      makePin({ id: 'hotel', isHotel: true, stopIndex: null, distanceToCamera: 320 }),
    ];

    const layout = computeProjectedPinLayout(pins, false);
    expect(layout.map((i) => i.pin.id)).toEqual([
      'hotel',
      'selected-out',
      'stop-1',
      'stop-3',
      'bg-near',
    ]);
  });

  it('staggers overlapping Day 1 downtown labels with zero overlaps and enables leader lines', () => {
    const densePins: ProjectedPinLabel[] = [
      makePin({ id: 'hotel', shortName: 'Greenview · 56 Khe Sanh', isHotel: true, x: 640, y: 400 }),
      makePin({ id: 's1', shortName: 'Hồ Xuân Hương', stopIndex: 1, x: 620, y: 398 }),
      makePin({ id: 's2', shortName: 'Ri 79', stopIndex: 2, x: 635, y: 402 }),
      makePin({ id: 's3', shortName: 'Dinh I', stopIndex: 3, x: 655, y: 404 }),
      makePin({ id: 's4', shortName: 'Hà Phương', stopIndex: 4, x: 642, y: 395 }),
      makePin({ id: 's5', shortName: 'Túi Mơ To', stopIndex: 5, x: 628, y: 408 }),
    ];

    const layout = computeProjectedPinLayout(densePins, false);
    const visibleItems = layout.filter((i) => !i.hidden);

    // Every high-priority pin remains visible
    expect(visibleItems).toHaveLength(densePins.length);

    // Zero pairwise bounding-box overlaps
    for (let i = 0; i < visibleItems.length; i++) {
      for (let j = i + 1; j < visibleItems.length; j++) {
        expect(boxesOverlap(visibleItems[i].box!, visibleItems[j].box!)).toBe(false);
      }
    }

    // Displaced labels activate leader lines back to pin anchor
    const displaced = visibleItems.filter((i) => i.needsLeader);
    expect(displaced.length).toBeGreaterThanOrEqual(4);
    for (const item of displaced) {
      expect(Math.hypot(item.drawX - item.pin.x, item.drawY - item.pin.y)).toBeGreaterThan(6);
    }
  });

  it('compacts or hides crowded out-of-route pins rather than colliding with higher-priority labels', () => {
    const crowdedPins: ProjectedPinLabel[] = [
      makePin({ id: 'hotel', shortName: 'Greenview', isHotel: true, x: 200, y: 300 }),
      ...Array.from({ length: 12 }, (_, idx) =>
        makePin({
          id: `out-${idx}`,
          shortName: `Địa điểm ngoài ${idx}`,
          x: 200 + (idx % 3) * 4,
          y: 300 + Math.floor(idx / 3) * 4,
        })
      ),
    ];

    const layout = computeProjectedPinLayout(crowdedPins, false);
    const visibleItems = layout.filter((i) => !i.hidden);
    const hiddenItems = layout.filter((i) => i.hidden);

    expect(hiddenItems.length).toBeGreaterThan(0);
    expect(visibleItems.every((i) => i.pin.isHotel || i.compact || !boxesOverlap(i.box!, visibleItems[0].box!))).toBe(true);

    // Visible items never overlap each other
    for (let i = 0; i < visibleItems.length; i++) {
      for (let j = i + 1; j < visibleItems.length; j++) {
        expect(boxesOverlap(visibleItems[i].box!, visibleItems[j].box!)).toBe(false);
      }
    }
  });
});
