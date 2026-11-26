import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectFilePayload, mergeP2SDelta, parseP2STelemetry } from './client.mjs';
import { validSimpleName } from './ftps.mjs';

test('P2S report deltas retain omitted fields, merge nested objects, and replace arrays', () => {
  const previous = { gcode_state: 'IDLE', device: { ctc: { info: { temp: 26, flags: 3 } } }, lights_report: [{ node: 'chamber_light', mode: 'off' }] };
  const next = mergeP2SDelta(previous, { device: { ctc: { info: { temp: 27 } } }, lights_report: [{ node: 'chamber_light', mode: 'on' }] });
  assert.equal(next.gcode_state, 'IDLE');
  assert.equal(next.device.ctc.info.temp, 27);
  assert.equal(next.device.ctc.info.flags, 3);
  assert.deepEqual(next.lights_report, [{ node: 'chamber_light', mode: 'on' }]);
});

test('P2S telemetry normalizes supported fields without interpreting packed temperatures', () => {
  const status = parseP2STelemetry(Buffer.from(JSON.stringify({ print: {
    gcode_state: 'RUNNING', mc_percent: 37, mc_remaining_time: 12, layer_num: 8, total_layer_num: 40,
    nozzle_temper: 218.5, nozzle_target_temper: 220, bed_temper: 59.8, bed_target_temper: 60,
    device: { ctc: { info: { temp: 31 } }, bed: { info: { temp: 123456 } }, airduct: { modeCur: 1, modeList: [0, 1] } },
    spd_lvl: 2, spd_mag: 124, cooling_fan_speed: 25, big_fan1_speed: 0, lights_report: [{ node: 'chamber_light', mode: 'on' }],
    ams: { ams: [{ id: 0, humidity: 30, tray: [{ tray_type: 'PLA', tray_color: 'FF0000FF', remain: 75 }] }] },
  } })));
  assert.equal(status.deviceState, 'RUNNING');
  assert.equal(status.progressPercent, 37);
  assert.equal(status.nozzleTemperatureC, 218.5);
  assert.equal(status.bedTemperatureC, 59.8);
  assert.equal(status.chamberTemperatureC, 31);
  assert.equal(status.speedLevel, 2);
  assert.equal(status.chamberLight, 'on');
  assert.equal(status.ams.trays[0].globalSlot, 0);
  assert.equal(status.ams.trays[0].hex, 'FF0000');
  assert.equal(status.ams.trays[0].remainingPercent, 75);
});

test('FTPS upload names allow supported file types but reject paths and traversal', () => {
  assert.equal(validSimpleName('ty-01ABCDEF0123456789ABCDEF01-test.gcode.3mf'), true);
  assert.equal(validSimpleName('source.3mf'), true);
  assert.equal(validSimpleName('model.stl'), true);
  assert.equal(validSimpleName('../other.gcode.3mf'), false);
  assert.equal(validSimpleName('folder/model.gcode.3mf'), false);
  assert.equal(validSimpleName('system.cfg'), false);
});

test('project-file command carries the selected plate and full project mapping', () => {
  assert.deepEqual(buildProjectFilePayload({
    sequenceId: '7', fileName: 'ty-test.gcode.3mf', gcodePath: 'Metadata/plate_2.gcode', plateId: 2,
    amsMapping: [-1, 3, 254], useAms: true, bedType: 'textured_plate',
  }), {
    sequence_id: '7', command: 'project_file', param: 'Metadata/plate_2.gcode', url: 'ftp:///ty-test.gcode.3mf',
    subtask_name: 'ty-test', use_ams: true, ams_mapping: [-1, 3, 254], bed_type: 'textured_plate',
    bed_leveling: true, flow_cali: true, vibration_cali: true, layer_inspect: false, timelapse: false,
    profile_id: '0', project_id: '0', subtask_id: '0', task_id: '0',
  });
  assert.throws(() => buildProjectFilePayload({ sequenceId: '8', fileName: 'bad.gcode.3mf', gcodePath: '../plate.gcode', plateId: 1, amsMapping: [0], useAms: true }), { code: 'INVALID_PROJECT_FILE' });
});
