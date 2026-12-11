import { snapshotMaterial } from './materialGeometry.js';

const categories = [
  { id: 1, name: 'Plate & Sheet', description: 'Flat stock for cutting and forming' },
  { id: 2, name: 'Bars & Profiles', description: 'Rolled bars and structural profiles' },
  { id: 3, name: 'Tube & Pipe', description: 'Hollow sections and mechanical pipe' },
  { id: 4, name: 'Bearings & Fasteners', description: 'Machine hardware and replacement parts' },
];

const locations = [
  { id: 1, code: 'RACK-A', name: 'Main Steel Rack', description: 'Heavy plate, bars and profiles' },
  { id: 2, code: 'RACK-B', name: 'Sheet Storage', description: 'Stainless, aluminum and thin stock' },
  { id: 3, code: 'BAY-C', name: 'Tube Bay', description: 'Pipe and hollow sections' },
  { id: 4, code: 'BIN-D', name: 'Parts Cabinet', description: 'Bearings and hardware bins' },
];

// [sku, name, category_id, material, form, tracking, length_mm, width_mm, height_mm, thickness_mm, diameter_mm, wall_mm, location_id, qty, reorder]
const materials = [
  ['MSP-06', 'Mild Steel Plate', 1, 'ASTM A36', 'plate', true, 2440, 1220, null, 6, null, null, 1, 26, 10],
  ['MSP-12', 'Mild Steel Plate', 1, 'ASTM A36', 'plate', true, 2440, 1220, null, 12, null, null, 1, 13, 8],
  ['SSS-15', 'Stainless Steel Sheet', 1, 'SS 304-2B', 'sheet', true, 2440, 1220, null, 1.5, null, null, 2, 22, 8],
  ['SSS-30', 'Stainless Steel Sheet', 1, 'SS 316L', 'sheet', true, 2440, 1220, null, 3, null, null, 2, 3, 6],
  ['ALS-20', 'Aluminum Sheet', 1, 'AA 5052-H32', 'sheet', true, 2440, 1220, null, 2, null, null, 2, 19, 6],
  ['ALS-50', 'Aluminum Plate', 1, 'AA 6061-T6', 'plate', true, 2440, 1220, null, 5, null, null, 2, 0, 4],
  ['CRS-12', 'Cold Rolled Sheet', 1, 'SPCC', 'sheet', true, 2440, 1220, null, 1.2, null, null, 2, 32, 12],
  ['RB-25', 'Round Bar', 2, 'SAE 1045', 'round_bar', true, 6000, null, null, null, 25, null, 1, 44, 12],
  ['RB-50', 'Round Bar', 2, 'SAE 1045', 'round_bar', true, 6000, null, null, null, 50, null, 1, 8, 8],
  ['FB-506', 'Flat Bar', 2, 'ASTM A36', 'flat_bar', true, 6000, 50, null, 6, null, null, 1, 37, 10],
  ['FB-758', 'Flat Bar', 2, 'ASTM A36', 'flat_bar', true, 6000, 75, null, 8, null, null, 1, 21, 6],
  ['AB-505', 'Equal Angle Bar', 2, 'ASTM A36', 'angle_bar', true, 6000, 50, 50, 5, null, null, 1, 11, 8],
  ['AB-756', 'Equal Angle Bar', 2, 'ASTM A36', 'angle_bar', true, 6000, 75, 75, 6, null, null, 1, 4, 8],
  ['CH-100', 'Steel Channel', 2, 'ASTM A36', 'other', false, 6000, 50, null, 5, null, null, 1, 9, 4],
  ['SQ-502', 'Square Tube', 3, 'ASTM A500 Grade B', 'square_tube', true, 6000, 50, 50, null, null, 2, 3, 42, 12],
  ['SQ-753', 'Square Tube', 3, 'ASTM A500 Grade B', 'square_tube', true, 6000, 75, 75, null, null, 3, 3, 8, 6],
  ['RT-100', 'Rectangular Tube', 3, 'ASTM A500 Grade B', 'rectangular_tube', true, 6000, 100, 50, null, null, 3, 3, 18, 5],
  ['RT-150', 'Rectangular Tube', 3, 'ASTM A500 Grade B', 'rectangular_tube', true, 6000, 150, 75, null, null, 4, 3, 0, 5],
  ['SP-050', 'Steel Pipe', 3, 'ASTM A53 Schedule 40', 'round_pipe', true, 6000, null, null, null, 60.3, 3.91, 3, 17, 6],
  ['SP-100', 'Steel Pipe', 3, 'ASTM A53 Schedule 40', 'round_pipe', true, 6000, null, null, null, 114.3, 6.02, 3, 3, 5],
  ['BR-6204', 'Deep Groove Bearing', 4, '6204-2RS / 52100 steel', 'other', false, null, 14, null, null, 47, null, 4, 36, 12],
  ['BR-6206', 'Deep Groove Bearing', 4, '6206-2RS / 52100 steel', 'other', false, null, 16, null, null, 62, null, 4, 23, 10],
  ['BT-M12', 'Hex Bolt', 4, 'M12 × 1.75 / Class 8.8', 'other', false, 50, null, null, null, 12, null, 4, 160, 40],
  ['BT-M16', 'Hex Bolt', 4, 'M16 × 2 / Class 8.8', 'other', false, 65, null, null, null, 16, null, 4, 92, 30],
  ['NT-M12', 'Hex Nut', 4, 'M12 × 1.75 / Class 8', 'other', false, null, 19, null, 10, 12, null, 4, 128, 40],
  ['NT-M16', 'Hex Nut', 4, 'M16 × 2 / Class 8', 'other', false, null, 24, null, 13, 16, null, 4, 0, 35],
  ['WS-M12', 'Flat Washer', 4, 'ISO 7089 / Zinc plated', 'other', false, null, null, null, 2.5, 24, null, 4, 115, 35],
  ['WS-M16', 'Flat Washer', 4, 'ISO 7089 / Zinc plated', 'other', false, null, null, null, 3, 30, null, 4, 86, 30],
];

export const demoAdmin = { id: 1, username: 'demo-admin', name: 'Javapro Administrator', role: 'admin', active: true };

export function demoDate(days = 0) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function createFixtures() {
  const products = materials.map(([sku, name, category_id, material, form, tracking, length_mm, width_mm, height_mm,
    thickness_mm, diameter_mm, wall_mm, location_id, , reorder_level], index) => ({
    id: index + 1, sku, name, category_id, material, form, tracking, length_mm, width_mm, height_mm,
    thickness_mm, diameter_mm, wall_mm, location_id, reorder_level, description: '', active: true,
  }));
  const locName = id => locations.find(row => row.id === id)?.name || '';
  const opening = {
    id: 1, kind: 'opening', date: demoDate(-24), reference: 'OPN-DEMO-001', reason: '', remarks: 'Demonstration opening count',
    by: demoAdmin.name, lines: materials.map((row, index) => ({
      product_id: index + 1, location_id: row[12], location: locName(row[12]), quantity: row[13], previous: 0, balance: row[13],
      material: snapshotMaterial(products[index]),
    })),
  };
  const activity = [
    { id: 2, kind: 'in', date: demoDate(-6), reference: 'REC-DEMO-018', reason: '', remarks: 'Replenishment received', by: 'Lina Reyes',
      lines: [{ product_id: 1, location_id: 1, location: locName(1), quantity: 8, previous: 26, balance: 34, material: snapshotMaterial(products[0]) }] },
    { id: 3, kind: 'out', date: demoDate(-3), reference: 'ISS-DEMO-009', reason: 'Machining job', remarks: 'Bracket fabrication', by: 'Ramon Cruz',
      lines: [{ product_id: 1, location_id: 1, location: locName(1), quantity: 4, previous: 34, balance: 30, material: snapshotMaterial(products[0]) },
        { product_id: 8, location_id: 1, location: locName(1), quantity: 6, previous: 44, balance: 38, material: snapshotMaterial(products[7]) }] },
    { id: 4, kind: 'in', date: demoDate(-1), reference: 'REC-DEMO-019', reason: '', remarks: 'Parts cabinet replenishment', by: 'Lina Reyes',
      lines: [{ product_id: 21, location_id: 4, location: locName(4), quantity: 12, previous: 36, balance: 48, material: snapshotMaterial(products[20]) }] },
  ];
  return {
    products,
    categories: categories.map(row => ({ ...row, active: true })),
    locations: locations.map(row => ({ ...row, active: true })),
    movements: [opening, ...activity],
    remnants: [],
    returns: [],
    remnantIssues: [],
    materialEvents: [],
    remnantSequence: 0,
    users: [{ ...demoAdmin }, { id: 2, username: 'lina.reyes', name: 'Lina Reyes', role: 'staff', active: true },
      { id: 3, username: 'ramon.cruz', name: 'Ramon Cruz', role: 'staff', active: true }],
    imports: [],
    settings: { company: 'Javapro Machinery Works', pieces: 'Pieces', pageSize: 10, timeZone: 'Asia/Singapore' },
  };
}
