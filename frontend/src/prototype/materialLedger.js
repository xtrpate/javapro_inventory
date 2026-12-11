import { demoAdmin, demoDate } from './fixtures.js';
import { conditions, dispositionSize, displayMeasure, measure, snapshotMaterial, textField, validateRemnantGeometry } from './materialGeometry.js';
import { nextReference, transactionReference } from './referenceNumbers.js';
import { containsPiece, countPieces, mergePieces, pieceNumbers, subtractPieces, validatePieceRanges } from './pieceRanges.js';

export const materialEventNames = {
  'remnant-out': 'Stock Out — Remnant',
  'unused-return': 'Return — Unused Material',
  'remnant-return': 'Return — Reusable Remnant',
  scrap: 'Return — Scrap',
  consumed: 'Material Consumed',
  loss: 'Cutting Loss',
  replaced: 'Remnant Replaced by Child Remnants',
  'inventory-scrap': 'Remnant Scrapped',
  'metadata': 'Remnant Metadata Updated',
};
export const statusNames = {
  available: 'Available', released: 'Released', consumed: 'Consumed',
  replaced: 'Replaced by Child Remnants', scrapped: 'Scrapped',
};
const dispositionKinds = ['scrap','consumed','loss'];
export const maxMeasuredReturnPieces = 50;
export function transactionFields(data, draft, prefix) {
  const reference = transactionReference(data,prefix,draft.requestId);
  const date = draft.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1000-01-01' ||
      date > demoDate() || new Date(date + 'T00:00:00Z').toJSON()?.slice(0, 10) !== date) {
    throw new Error('Enter a valid date on or before today.');
  }
  const actorId = Number(draft.actorId || demoAdmin.id);
  const actor = actorId === demoAdmin.id ? demoAdmin : data.users.find(row => row.id === actorId && row.active);
  if (!actor) throw new Error('Select an active demo operator.');
  return { reference, requestId: draft.requestId, date, by: actor.name, remarks: textField(draft.remarks, 'remarks', 500),
    externalReference: textField(draft.externalReference, 'external reference', 120) };
}

function activeLocation(data, id) {
  const location = data.locations.find(row => row.id === Number(id) && row.active);
  if (!location) throw new Error('Select an active storage location.');
  return location;
}

export function issueList(data) {
  const full = data.movements.filter(row => row.kind === 'out').map(row => ({
    id: 'full-' + row.id, reference: row.reference, date: row.date, reason: row.reason,
    lines: row.lines.map((line, index) => {
      const product = data.products.find(item => item.id === line.product_id);
      return {
        id: String(index + 1), quantity: line.quantity, location_id: line.location_id,
        location: line.location,
        material: line.material || (product && { ...snapshotMaterial(product), tracking: false }),
        legacy: !line.material,
      };
    }).filter(line => line.material),
  }));
  return [...data.remnantIssues.toReversed(), ...full.toReversed()]
    .sort((a, b) => b.date.localeCompare(a.date));
}

function issuedSource(data, draft) {
  const issue = issueList(data).find(item => item.id === draft.issueId);
  const line = issue?.lines.find(item => item.id === draft.lineId);
  if (!line) throw new Error('Select a valid Stock Out transaction line.');
  return { issue, line };
}

export function issuedPieceLedger(data, issue, line) {
  const byPiece = new Map();
  const grouped = [];
  const { unit, size } = measure(line.material);
  for (const row of data.returns) {
    if (row.issueId !== issue.id || row.lineId !== line.id) continue;
    if (row.pieceRanges && !row.allocations) {
      grouped.push(row);
      continue;
    }
    for (const allocation of row.allocations ?? [row]) {
      const entry = byPiece.get(allocation.piece) ?? [];
      entry.push({ ...allocation, date: row.date, kind: row.kind });
      byPiece.set(allocation.piece, entry);
    }
  }
  const restored = grouped.filter(row => row.kind === 'unused').flatMap(row => row.pieceRanges);
  const accounted = grouped.filter(row => row.kind !== 'unused').flatMap(row => row.pieceRanges);
  const closed = [...restored, ...accounted];
  for (const [piece, used] of byPiece) {
    (used.some(row => row.kind === 'unused') ? restored : accounted).push([piece, piece]);
    if (used.reduce((sum, row) => sum + row.accounted, 0) >= size) closed.push([piece, piece]);
  }
  const range = [[1, Number(line.quantity)]];
  const open = subtractPieces(range, mergePieces(closed));
  const unused = subtractPieces(range, mergePieces([...restored, ...accounted]));
  return { issue, line, unit, size, byPiece, grouped, open, unused, previouslyReturned: countPieces(mergePieces(restored)),
    previouslyAccounted: countPieces(mergePieces(accounted)), remainingReturnable: countPieces(open) };
}

export function allowanceForPiece(ledger, piece) {
  const { issue, line, unit, size, byPiece, grouped } = ledger;
  const used = [...(byPiece.get(piece) ?? []),
    ...grouped.filter(row => containsPiece(row.pieceRanges, piece)).map(row => ({ ...row, accounted: size }))];
  const remaining = size - used.reduce((total, row) => total + row.accounted, 0);
  return { issue, line, piece, key: [issue.id, line.id, piece].join(':'), unit, size, remaining, used };
}

export function returnAllowance(data, draft) {
  const { issue, line } = issuedSource(data, draft);
  return allowanceForPiece(issuedPieceLedger(data, issue, line), readPiece(line, draft.piece));
}

function readPiece(line, value) {
  if (!/^[1-9]\d{0,9}$/.test(String(value))) throw new Error('Enter a valid issued piece number.');
  const piece = Number(value);
  if (piece > line.quantity) throw new Error('The piece number exceeds the quantity issued on this line.');
  return piece;
}

function event(kind, transaction, item, values = {}) {
  return { ...transaction, id: crypto.randomUUID(), kind, material: item.material, location_id: item.location_id,
    location: item.location, quantity: 0, ...values };
}

export function prepareRemnantIssue(data, draft) {
  const transaction = transactionFields(data, draft, 'OUT');
  const reason = textField(draft.reason, 'release purpose', 150, true);
  if (!Array.isArray(draft.ids) || !draft.ids.length || draft.ids.length > 100) throw new Error('Select 1–100 available remnants.');
  if (new Set(draft.ids).size !== draft.ids.length) throw new Error('Select each remnant only once.');
  const selected = draft.ids.map(id => {
    const remnant = data.remnants.find(row => row.id === id && row.status === 'available');
    if (!remnant) throw new Error('A selected remnant is no longer available.');
    if (transaction.date < remnant.updatedAt) throw new Error('Release date cannot precede the last remnant change.');
    if (!data.products.some(row => row.id === remnant.material.product_id && row.active)) throw new Error('A selected remnant belongs to an inactive product.');
    const location = activeLocation(data, remnant.location_id);
    return { remnant, location };
  });
  const id = crypto.randomUUID();
  const lines = selected.map(({ remnant, location }, index) => ({ id: String(index + 1), quantity: 1,
    material: remnant.material, location_id: location.id, location: location.name,
    remnantId: remnant.id, remnantCode: remnant.code, rootId: remnant.rootId, condition: remnant.condition }));
  const movements = lines.map(line => event('remnant-out', transaction, line, {
    issueId: id, lineId: line.id, remnantId: line.remnantId, remnantCode: line.remnantCode, rootId: line.rootId,
    previous: 'Available', balance: 'Released', quantity: 1, reason, condition: line.condition,
    amount: measure(line.material).size, unit: measure(line.material).unit,
  }));
  return { issue: { ...transaction, id, reason, lines }, movements,
    remnants: data.remnants.map(row => draft.ids.includes(row.id) ? { ...row, status: 'released', updatedAt: transaction.date } : row) };
}

function preparePieceReturn(data, draft, availableAtLocation, transaction, allocation, returnId, remnantOffset = 0) {
  const { issue, line, piece, key, unit, size, remaining, used } = allocation;
  if (transaction.date < issue.date || used.some(row => row.date > transaction.date)) {
    throw new Error('Return date cannot precede the issue or a previous return for this piece.');
  }
  if (remaining <= 0) throw new Error('This issued piece is already fully reconciled.');
  if (!['unused','reusable','scrap','consumed'].includes(draft.kind)) throw new Error('Select a valid return condition.');
  if (draft.kind === 'unused' && used.length) throw new Error('A previously accounted piece cannot be returned unused.');
  const parent = data.remnants.find(row => row.id === line.remnantId);
  if (line.remnantId && (!parent || !['released','replaced'].includes(parent.status))) throw new Error('The source remnant is no longer in a returnable state.');

  const base = { ...transaction, id: returnId, kind: draft.kind, sourceKey: key, piece, issueId: issue.id, lineId: line.id,
    sourceReference: issue.reference, project: textField(draft.project || issue.reason, 'project reference', 150),
    material: line.material, rootId: line.rootId || key, parentId: parent?.id || null, parentCode: parent?.code || '',
    location_id: line.location_id, location: line.location || data.locations.find(row => row.id === line.location_id)?.name,
    unit, issued: size, prior: size - remaining };
  let allowance = remaining;
  let restore = null;
  let restoredParent = null;
  const children = [];
  const movements = [];
  function account(amount) {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > allowance) {
      throw new Error('Combined returned and disposed material exceeds the remaining allowance of ' + displayMeasure(unit, remaining) + '.');
    }
    allowance -= amount;
  }
  function dispose(kind, amount, reason) {
    account(amount);
    movements.push(event(kind, transaction, base, { amount, unit, reason,
      previous: displayMeasure(unit, allowance + amount), balance: displayMeasure(unit, allowance),
      remnantId: parent?.id, remnantCode: parent?.code }));
  }

  if (draft.kind === 'unused') {
    if (!conditions.slice(0,2).includes(draft.condition)) throw new Error('Select an acceptable condition for an unused return.');
    const location = activeLocation(data, draft.locationId);
    if (!data.products.some(row => row.id === line.material.product_id && row.active)) throw new Error('The original product is inactive or unavailable.');
    account(size);
    const previous = parent ? statusNames[parent.status] : availableAtLocation(line.material.product_id, location.id);
    if (!parent && previous >= 2147483647) throw new Error('The destination has reached the maximum piece balance.');
    const balance = parent ? 'Available' : previous + 1;
    if (!parent) restore = { product_id: line.material.product_id, location_id: location.id, location: location.name,
      quantity: 1, previous, balance, material: line.material };
    else restoredParent = { ...parent, status: 'available', condition: draft.condition, location_id: location.id,
      location: location.name, updatedAt: transaction.date };
    movements.push(event('unused-return', transaction, { ...base, location_id: location.id, location: location.name },
      { quantity: 1, amount: size, unit, remnantId: parent?.id, remnantCode: parent?.code, previous, balance, condition: draft.condition }));
  } else if (draft.kind === 'reusable') {
    if (!Array.isArray(draft.remnants) || !draft.remnants.length || draft.remnants.length > 24) throw new Error('Enter 1–24 separate remnants.');
    const planar = unit === 'area';
    const manual = draft.remnants.length > 1 || line.material.shape === 'irregular' ||
      draft.remnants.some(row => row.shape === 'irregular') || (planar && used.length > 0);
    if (manual && !draft.manual) throw new Error('Confirm physical verification of the pieces and their layout.');
    for (const row of draft.remnants) {
      if (!conditions.includes(row.condition)) throw new Error('Select a valid condition for each remnant.');
      const material = validateRemnantGeometry(line.material, row, draft.rotate === true);
      const location = activeLocation(data, row.locationId);
      const amount = measure(material).size;
      account(amount);
      const child = { id: crypto.randomUUID(), code: nextReference(data,'REM',remnantOffset + children.length + 1),
        material, location_id: location.id, location: location.name, condition: row.condition,
        photo: row.photo === true, notes: textField(row.notes, 'condition notes', 250),
        status: 'available', createdAt: transaction.date, updatedAt: transaction.date,
        issueId: issue.id, lineId: line.id, returnId: base.id, parentId: base.parentId,
        rootId: base.rootId, sourceReference: issue.reference, returnReference: transaction.reference, remarks: transaction.remarks };
      children.push(child);
      movements.push(event('remnant-return', transaction, child, { quantity: 1, amount, unit, remnantId: child.id,
        remnantCode: child.code, previous: 'Issued material', balance: 'Available', condition: child.condition }));
    }
  } else {
    const amount = draft.reconcile ? allowance : dispositionSize(unit, draft.amount);
    dispose(draft.kind, amount, textField(draft.reason, 'disposition reason', 250, true));
  }
  if (draft.extra?.kind) {
    if (draft.kind !== 'reusable' || !dispositionKinds.includes(draft.extra.kind)) throw new Error('Choose a valid additional disposition.');
    dispose(draft.extra.kind, draft.extra.reconcile ? allowance : dispositionSize(unit, draft.extra.amount),
      textField(draft.extra.reason, 'additional disposition reason', 250, true));
  }
  const priorChildren = used.some(row => row.childIds?.length);
  const posted = { ...base, accounted: remaining - allowance, remaining: allowance,
    childIds: children.map(row => row.id), manual: draft.manual === true, rotate: draft.rotate === true };
  let nextParent = restoredParent;
  if (!nextParent && parent) {
    const status = children.length || priorChildren ? 'replaced' : allowance === 0 ? draft.kind === 'scrap' ? 'scrapped' : 'consumed' : parent.status;
    nextParent = { ...parent, status, updatedAt: transaction.date };
    if (parent.status !== status) movements.push(event(status === 'replaced' ? 'replaced' : status === 'scrapped' ? 'scrap' : 'consumed',
      transaction, parent, { remnantId: parent.id, remnantCode: parent.code, previous: statusNames[parent.status], balance: statusNames[status] }));
  }
  for (const move of movements) Object.assign(move, { returnId: base.id, issueId: issue.id, lineId: line.id, piece,
    sourceReference: issue.reference, parentId: base.parentId, parentCode: base.parentCode, rootId: base.rootId, project: base.project });
  return { posted, movements, restore, children, nextParent };
}

function prepareWholePieceGroup(data, draft, availableAtLocation, transaction, ledger, ranges, quantity, id) {
  const { issue, line } = ledger;
  const unused = draft.kind === 'unused';
  const location = unused ? activeLocation(data, draft.locationId) : data.locations.find(row => row.id === line.location_id);
  const productId = line.material.product_id;
  const posted = { ...transaction, id, kind: draft.kind, issueId: issue.id, lineId: line.id, pieceRanges: ranges,
    sourceReference: issue.reference, project: textField(draft.project || issue.reason, 'project reference', 150),
    material: line.material, location_id: location?.id ?? line.location_id, location: location?.name ?? line.location,
    unit: 'piece', issued: quantity, accounted: quantity, prior: 0, remaining: 0,
    remainingReturnable: ledger.remainingReturnable - quantity, childIds: [] };
  let restore = null;
  let details;
  if (unused) {
    if (!conditions.slice(0, 2).includes(draft.condition)) throw new Error('Select an acceptable condition for an unused return.');
    if (!data.products.some(row => row.id === productId && row.active)) throw new Error('The original product is inactive or unavailable.');
    const previous = availableAtLocation(productId, location.id);
    const balance = previous + quantity;
    if (balance > 2147483647) throw new Error('The destination has reached the maximum piece balance.');
    restore = { product_id: productId, location_id: location.id, location: location.name,
      quantity, previous, balance, material: line.material };
    details = { quantity, previous, balance, condition: draft.condition };
  } else {
    details = { reason: textField(draft.reason, 'disposition reason', 250, true) };
  }
  const movements = [event(unused ? 'unused-return' : draft.kind, transaction, posted, {
    ...details, amount: quantity, unit: 'piece', returnId: id, sourceReference: issue.reference,
    issueId: issue.id, lineId: line.id, pieceRanges: ranges, project: posted.project,
  })];
  return { posted, movements, restore, remnants: data.remnants };
}

export function prepareMaterialReturn(data, draft, availableAtLocation) {
  const transaction = transactionFields(data, draft, 'RET');
  const id = crypto.randomUUID();
  const { issue, line } = issuedSource(data, draft);
  if (!data.products.some(row => row.id === line.material.product_id)) throw new Error('The original product is unavailable.');
  if (transaction.date < issue.date) throw new Error('Return date cannot precede the issue.');
  const ledger = issuedPieceLedger(data, issue, line);
  let ranges;
  if (draft.selection !== undefined) {
    if (draft.selection?.issueId !== issue.id || draft.selection?.lineId !== line.id) {
      throw new Error('The selected pieces belong to a different Stock Out transaction or line.');
    }
    ranges = validatePieceRanges(draft.selection.ranges, Number(line.quantity));
    const eligible = draft.kind === 'unused' ? ledger.unused : ledger.open;
    if (subtractPieces(ranges, eligible).length) throw new Error('The selection contains pieces that are already returned or accounted for.');
  } else {
    const piece = readPiece(line, draft.piece);
    ranges = [[piece, piece]];
  }
  const quantity = countPieces(ranges);
  if (!['unused', 'reusable', 'scrap', 'consumed'].includes(draft.kind)) throw new Error('Select a valid return condition.');
  if (draft.kind === 'reusable' && !line.material.tracking) throw new Error('This product does not support remnant tracking.');
  if (quantity > 1 && line.material.tracking && draft.verifyPieces !== true) {
    throw new Error('Verify that the selected pieces match the physical materials being returned.');
  }
  if (quantity > 1 && (draft.kind === 'unused' || !line.material.tracking)) {
    return prepareWholePieceGroup(data, draft, availableAtLocation, transaction, ledger, ranges, quantity, id);
  }
  if (quantity > maxMeasuredReturnPieces) throw new Error('Review up to ' + maxMeasuredReturnPieces + ' individually measured pieces per return.');

  const details = new Map();
  if (quantity > 1) {
    if (!Array.isArray(draft.details) || draft.details.length !== quantity) throw new Error('Enter return details for every selected piece.');
    for (const detail of draft.details) {
      if (!detail || !Number.isSafeInteger(detail.piece) || !containsPiece(ranges, detail.piece) || details.has(detail.piece)) {
        throw new Error('Return details must identify each selected piece exactly once.');
      }
      details.set(detail.piece, detail);
    }
  }
  const changes = [];
  let offset = 0;
  for (const piece of pieceNumbers(ranges)) {
    const pieceDraft = quantity === 1 ? draft : { ...details.get(piece), kind: draft.kind, project: draft.project };
    const change = preparePieceReturn(data, pieceDraft, availableAtLocation, transaction, allowanceForPiece(ledger, piece), id, offset);
    changes.push(change);
    offset += change.children.length;
  }
  const first = changes[0];
  const allocations = changes.map(change => change.posted);
  const sum = key => allocations.reduce((total, allocation) => total + allocation[key], 0);
  const remainingReturnable = ledger.remainingReturnable - allocations.filter(row => row.remaining === 0).length;
  const posted = quantity === 1 ? { ...first.posted, remainingReturnable } : {
    ...first.posted, sourceKey: undefined, rootId: undefined, piece: undefined, pieceRanges: ranges, remainingReturnable,
    issued: sum('issued'), accounted: sum('accounted'), prior: sum('prior'), remaining: sum('remaining'),
    childIds: allocations.flatMap(row => row.childIds),
    allocations: allocations.map(({ piece, sourceKey, rootId, issued, accounted, prior, remaining, childIds }) =>
      ({ piece, sourceKey, rootId, issued, accounted, prior, remaining, childIds })),
  };
  const parents = new Map(changes.filter(change => change.nextParent).map(change => [change.nextParent.id, change.nextParent]));
  return { posted, movements: changes.flatMap(change => change.movements), restore: first.restore,
    remnants: [...data.remnants.map(row => parents.get(row.id) ?? row), ...changes.flatMap(change => change.children)] };
}

export function updateRemnant(data, id, draft) {
  const row = data.remnants.find(item => item.id === id && item.status === 'available');
  if (!row) throw new Error('Select an available remnant.');
  const scrap = draft.kind === 'scrap';
  const transaction = transactionFields(data, draft, scrap ? 'SCR' : 'META');
  if (transaction.date < row.updatedAt) throw new Error('Date cannot precede the last remnant change.');
  if (!scrap && !conditions.includes(draft.condition)) throw new Error('Select a valid material condition.');
  const location = !scrap && draft.locationId ? activeLocation(data, draft.locationId) : null;
  const reason = textField(draft.reason, scrap ? 'scrap reason' : 'condition notes', 250, scrap);
  const next = { ...row, updatedAt: transaction.date, ...(scrap ? { status: 'scrapped' } : {
    condition: draft.condition,
    notes: reason,
    ...(location ? { location_id: location.id, location: location.name } : {}),
  }) };
  const size = measure(row.material);
  return { remnants: data.remnants.map(item => item.id === id ? next : item),
    movement: event(scrap ? 'inventory-scrap' : 'metadata', transaction, next, { remnantId: row.id, remnantCode: row.code,
      sourceReference: row.sourceReference, rootId: row.rootId, returnId: row.returnId, issueId: row.issueId,
      parentId: row.parentId, previous: scrap ? 'Available' : row.condition + (location && location.id !== row.location_id ? ' · ' + row.location : ''),
      balance: scrap ? 'Scrapped' : next.condition + (location && location.id !== row.location_id ? ' · ' + next.location : ''),
      condition: next.condition, amount: scrap ? size.size : null, unit: size.unit, reason }) };
}

export function remnantHistory(data, row) {
  return data.materialEvents.filter(event => event.remnantId === row.id || event.parentId === row.id ||
    (event.rootId && event.rootId === row.rootId));
}
