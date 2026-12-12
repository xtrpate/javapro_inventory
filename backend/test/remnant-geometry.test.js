import assert from 'node:assert/strict';
import test from 'node:test';
import { remnantGeometry } from '../../shared/remnant-geometry.js';

test('planar remnants retain thickness and calculate usable area to schema precision', () => {
  for (const material_form of ['sheet', 'plate']) {
    const original = { material_form, material_grade: 'A36', remnant_tracking_enabled: true,
      length_mm: '1000.000', width_mm: '400.000', thickness_mm: '2.500' };
    const geometry = remnantGeometry(original, { length_mm: '120.125', width_mm: '100.250' });
    assert.deepEqual(geometry, { shape: 'rectangle', dimensions: { length_mm: '120.125', width_mm: '100.250', thickness_mm: '2.500' },
      usable_area_mm2: '12042.531', usable_length_mm: null });
    for (const input of [
      { length_mm: '1000', width_mm: '400' },
      { length_mm: '120', width_mm: '400.001' },
      { length_mm: '120.0001', width_mm: '40' },
      { length_mm: '0', width_mm: '30' },
      { length_mm: '20', width_mm: '20', cutouts: [] },
      { length_mm: '20', width_mm: '20', thickness_mm: '1' },
    ]) assert.throws(() => remnantGeometry(original, input));
  }
});

test('linear remnants preserve each original cross-section and reject invalid hollow or angle geometry', () => {
  const specifications = {
    round_bar: { diameter_mm: '25' },
    flat_bar: { width_mm: '50', thickness_mm: '3' },
    square_bar: { width_mm: '25' },
    round_pipe: { diameter_mm: '40', wall_thickness_mm: '2.500' },
    square_tube: { width_mm: '30', wall_thickness_mm: '2' },
    rectangular_tube: { width_mm: '40', height_mm: '30', wall_thickness_mm: '3' },
    angle_bar: { width_mm: '40', second_leg_mm: '35', thickness_mm: '3' },
  };
  for (const [material_form, crossSection] of Object.entries(specifications)) {
    const source = { material_form, material_grade: 'A36', remnant_tracking_enabled: true, length_mm: '1000', ...crossSection };
    const geometry = remnantGeometry(source, { length_mm: '300.125' });
    assert.equal(geometry.shape, 'linear');
    assert.equal(geometry.usable_length_mm, '300.125');
    for (const [key, value] of Object.entries(crossSection)) assert.equal(Number(geometry.dimensions[key]), Number(value));
    assert.throws(() => remnantGeometry(source, { length_mm: '1000.001' }), /exceeds/);
    assert.throws(() => remnantGeometry(source, { length_mm: '30', width_mm: '10' }), /only/);
    if (source.wall_thickness_mm) assert.throws(() => remnantGeometry({ ...source, wall_thickness_mm: '100' }, { length_mm: '40' }), /half/);
    if (material_form === 'angle_bar') assert.throws(() => remnantGeometry({ ...source, thickness_mm: '35' }, { length_mm: '40' }), /smaller/);
  }
});
