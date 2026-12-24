import { describe, expect, it } from 'vitest';
import { fitWithin } from '../utils/previewImage';

describe('preview sizing', () => {
  it('scales long edge to the limit, keeps aspect ratio', () => {
    expect(fitWithin(4672, 7008, 2000)).toEqual({ width: 1333, height: 2000, scaled: true });
    expect(fitWithin(7008, 4672, 2000)).toEqual({ width: 2000, height: 1333, scaled: true });
  });
  it('does not touch images that are already small', () => {
    expect(fitWithin(1600, 1200, 2000)).toEqual({ width: 1600, height: 1200, scaled: false });
    expect(fitWithin(2000, 1500, 2000).scaled).toBe(false);
  });
});
