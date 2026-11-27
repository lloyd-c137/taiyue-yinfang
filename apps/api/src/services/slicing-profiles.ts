const NOZZLES = new Set(['0.2', '0.4', '0.6', '0.8']);
const MATERIALS = ['Generic PLA', 'Bambu PLA Basic'];

export type SliceProfile = { id: string; label: string; filaments: { id: string; label: string }[] };

/** Accept only installed P2S profile identifiers; labels and paths are generated locally. */
export function sanitizeSliceProfiles(value: unknown): SliceProfile[] {
  if (!value || typeof value !== 'object') return [];
  const raw = value as { available?: unknown; profiles?: unknown };
  if (raw.available !== true || !Array.isArray(raw.profiles) || raw.profiles.length > 4) return [];
  const seen = new Set<string>(), result: SliceProfile[] = [];
  for (const entry of raw.profiles) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as { id?: unknown; filaments?: unknown }, nozzle = row.id;
    if (typeof nozzle !== 'string' || !NOZZLES.has(nozzle) || seen.has(nozzle) || !Array.isArray(row.filaments)) continue;
    seen.add(nozzle);
    const suffix = nozzle === '0.4' ? '' : ` ${nozzle} nozzle`;
    const filaments = MATERIALS.flatMap((material) => {
      const id = `${material} @BBL P2S${suffix}.json`;
      return (row.filaments as any[]).some((f) => f && f.id === id) ? [{ id, label: `${material} @BBL P2S${suffix}` }] : [];
    });
    if (filaments.length) result.push({ id: nozzle, label: `${nozzle} mm`, filaments });
  }
  return result;
}

export function profilesFromStored(value: unknown): SliceProfile[] {
  if (typeof value !== 'string') return [];
  try { return sanitizeSliceProfiles({ available: true, profiles: JSON.parse(value) }); }
  catch { return []; }
}
