import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { inspectSliced3MF, resolveAmsMapping } from '../src/lib/p2s-3mf';

const text = (value: string) => new TextEncoder().encode(value);

describe('P2S sliced 3MF inspection', () => {
  it('requires plate G-code and metadata and maps the full project filament list', async () => {
    const config = `<config><metadata key="printer_model_id" value="Bambu Lab P2S 0.4 nozzle"/><metadata key="nozzle_diameters" value="0.4"/><plate><metadata key="index" value="1"/><metadata key="plater_name" value="Test"/><metadata key="gcode_file" value="Metadata/plate_1.gcode"/><metadata key="thumbnail_file" value="Metadata/plate_1.png"/><metadata key="filament_maps" value="1, 1, 1, 1"/><metadata key="prediction" value="120"/><filament id="4" tray_info_idx="GFA01" type="PLA" color="#FF0000" used_g="2.5"/></plate></config>`;
    const archive = zipSync({
      'Metadata/slice_info.config': text(config),
      'Metadata/plate_1.gcode': text('G28\n'),
    });
    const parsed = await inspectSliced3MF('test.gcode.3mf', archive);
    expect(parsed.kind).toBe('SLICED');
    if (parsed.kind !== 'SLICED') return;
    expect(parsed.projectFilamentCount).toBe(4);
    expect(parsed.printerModelId).toContain('P2S');
    expect(parsed.nozzleDiameters).toEqual([0.4]);
    expect(parsed.plates[0]).toMatchObject({ id: 1, name: 'Test', estimatedSeconds: 120, gcodePath: 'Metadata/plate_1.gcode' });
    const mapping = resolveAmsMapping(parsed, 1, [{ globalSlot: 2, trayInfoIdx: 'GFA01', material: 'PLA', color: 'FF0000FF', loaded: true }], null);
    expect(parsed.plates[0].filaments[0].id).toBe(3);
    expect(mapping).toEqual({ ok: true, mapping: [-1, -1, -1, 2], issues: [] });
    expect(resolveAmsMapping(parsed, 1, [], { globalSlot: 254, trayInfoIdx: 'GFA01', material: 'PLA', color: 'FF0000FF', loaded: true }))
      .toEqual({ ok: true, mapping: [-1, -1, -1, 254], issues: [] });
    expect(resolveAmsMapping(parsed, 1, [], { globalSlot: 254, trayInfoIdx: 'GFA01', material: 'PLA', color: '00FF00FF', loaded: true }).issues)
      .toEqual(['FILAMENT_4_UNMAPPED']);
  });

  it('does not treat source 3MF or a sliced extension without a plate G-code as printable', async () => {
    expect(await inspectSliced3MF('source.3mf', new Uint8Array())).toMatchObject({ kind: 'UNSLICED', printable: false });
    const archive = zipSync({ 'Metadata/slice_info.config': text('<config/>') });
    expect(await inspectSliced3MF('source.gcode.3mf', archive)).toMatchObject({ kind: 'UNSLICED', printable: false });
  });

  it('uses bounded Bambu project settings as a fallback printer identity', async () => {
    const config = `<config><metadata key="nozzle_diameters" value="0.4"/><plate><metadata key="index" value="1"/><metadata key="gcode_file" value="Metadata/plate_1.gcode"/><metadata key="filament_maps" value="1"/><filament id="1" type="PLA" color="#FFFFFF" used_g="1"/></plate></config>`;
    const archive = zipSync({
      'Metadata/slice_info.config': text(config),
      'Metadata/project_settings.config': text(JSON.stringify({ printer_model: 'Bambu Lab P2S' })),
      'Metadata/plate_1.gcode': text('G28\n'),
    });
    const parsed = await inspectSliced3MF('p2s.gcode.3mf', archive);
    expect(parsed).toMatchObject({ kind: 'SLICED', printerModelId: 'Bambu Lab P2S' });
  });

  it('ignores malformed optional project settings while preserving bounded slice parsing', async () => {
    const config = `<config><metadata key="printer_model_id" value="Bambu Lab P2S"/><plate><metadata key="index" value="1"/><metadata key="gcode_file" value="Metadata/plate_1.gcode"/><metadata key="filament_maps" value="1"/><filament id="1" type="PLA" color="#FFFFFF" used_g="1"/></plate></config>`;
    const archive = zipSync({
      'Metadata/slice_info.config': text(config),
      'Metadata/project_settings.config': text('{bad json'),
      'Metadata/plate_1.gcode': text('G28\n'),
    });
    expect(await inspectSliced3MF('p2s.gcode.3mf', archive)).toMatchObject({ kind: 'SLICED', printerModelId: 'Bambu Lab P2S' });
  });
});
