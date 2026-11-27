import { describe, expect, it } from 'vitest';
import { profilesFromStored, sanitizeSliceProfiles } from '../src/services/slicing-profiles';

describe('local P2S slicing capability profiles', () => {
  const valid = { available: true, profiles: [{ id: '0.4', label: 'attacker supplied label', filaments: [
    { id: 'Generic PLA @BBL P2S.json', label: 'attacker supplied path' },
    { id: 'Generic PLA @BBL X1C.json', label: 'unsupported' },
  ] }] };

  it('keeps only known P2S profile IDs and creates safe display labels', () => {
    expect(sanitizeSliceProfiles(valid)).toEqual([{ id: '0.4', label: '0.4 mm', filaments: [
      { id: 'Generic PLA @BBL P2S.json', label: 'Generic PLA @BBL P2S' },
    ] }]);
  });

  it('fails closed for unavailable, malformed, excessive and duplicate profile claims', () => {
    expect(sanitizeSliceProfiles({ ...valid, available: false })).toEqual([]);
    expect(sanitizeSliceProfiles({ available: true, profiles: Array(5).fill(valid.profiles[0]) })).toEqual([]);
    expect(sanitizeSliceProfiles({ available: true, profiles: [valid.profiles[0], valid.profiles[0]] })).toHaveLength(1);
    expect(profilesFromStored('{bad')).toEqual([]);
    expect(profilesFromStored(JSON.stringify(valid.profiles))).toEqual(sanitizeSliceProfiles(valid));
  });
});
