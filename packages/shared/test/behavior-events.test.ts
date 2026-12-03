import { describe, expect, it } from 'vitest';
import { EventsReq } from '../src';
import { isQuickUpSwipe, summarizeSwipe } from '../../../apps/web/src/lib/swipe';

describe('shopping behavior events', () => {
  it('summarizes gestures without coordinates and ignores taps', () => {
    expect(summarizeSwipe(0, -100, 200)).toEqual({ direction: 'up', angleDegrees: 0, distancePixels: 100, speedPixelsPerSecond: 500 });
    expect(summarizeSwipe(100, -100, 200)).toEqual({ direction: 'up', angleDegrees: 45, distancePixels: 140, speedPixelsPerSecond: 700 });
    expect(summarizeSwipe(10, 10, 100)).toBeNull();
    expect(isQuickUpSwipe(summarizeSwipe(0, -120, 100)!)).toBe(true);
    expect(isQuickUpSwipe(summarizeSwipe(100, -100, 100)!)).toBe(false);
    expect(isQuickUpSwipe(summarizeSwipe(0, 120, 100)!)).toBe(false);
    expect(isQuickUpSwipe(summarizeSwipe(0, -120, 500)!)).toBe(false);
  });
  it('preserves ranking context and filters out unrelated fields', () => {
    const { events } = EventsReq.parse({ events: [
      { name: 'model_card_view', props: { position: 3, durationSeconds: 4, sort: 'recommended', filtered: true, studentName: 'private' } },
      { name: 'shop_browse_depth', props: { position: 12, results: 25, sort: 'catalog', filtered: false } },
      { name: 'model_wishlist_action', props: { choice: 'add', position: 3, sort: 'recommended' } },
      { name: 'model_customize', props: { kind: 'quantity', value: '2', text: 'private' } },
    ] });
    expect(events[0].props).toEqual({ position: 3, durationSeconds: 4, sort: 'recommended', filtered: true });
    expect(events[1].props).toEqual({ position: 12, results: 25, sort: 'catalog', filtered: false });
    expect(events[2].props).toEqual({ choice: 'add', position: 3, sort: 'recommended' });
    expect(events[3].props).toEqual({ kind: 'quantity', value: '2' });
  });
  it('accepts measured properties but strips identifiers and unknown fields', () => {
    const result = EventsReq.parse({ events: [{ schemaVersion: 2, name: 'shop_touch_swipe', sessionId: 'abcdefgh', studentId: 'student', props: { direction: 'up', angleDegrees: 45, distancePixels: 140, speedPixelsPerSecond: 700, x: 42 } },
      { schemaVersion: 2, name: 'model_card_view', modelId: 'model', props: { position: 2, durationSeconds: 3 } },
      { schemaVersion: 2, name: 'model_view_close', modelId: 'model', props: { visitNumber: 2, durationSeconds: 4 } }] });
    expect(result.events[0].props).toEqual({ direction: 'up', angleDegrees: 45, distancePixels: 140, speedPixelsPerSecond: 700 });
    expect(result.events[0]).not.toHaveProperty('studentId');
    expect(result.events[1].props).toEqual({ position: 2, durationSeconds: 3 });
    expect(result.events[2].props).toEqual({ visitNumber: 2, durationSeconds: 4 });
  });
});
