// Inclusive ranges of issued piece numbers. A full-line selection needs only one range.
export function countPieces(ranges) {
  return ranges.reduce((count, [first, last]) => count + last - first + 1, 0);
}

export function mergePieces(ranges) {
  const merged = [];
  for (const [first, last] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && first <= previous[1] + 1) previous[1] = Math.max(previous[1], last);
    else merged.push([first, last]);
  }
  return merged;
}

export function subtractPieces(ranges, excluded) {
  const kept = [];
  let index = 0;
  for (const [first, last] of ranges) {
    let start = first;
    while (excluded[index] && excluded[index][1] < start) index++;
    while (excluded[index] && excluded[index][0] <= last) {
      const [cutStart, cutEnd] = excluded[index];
      if (cutStart > start) kept.push([start, cutStart - 1]);
      start = Math.max(start, cutEnd + 1);
      if (start > last) break;
      index++;
    }
    if (start <= last) kept.push([start, last]);
  }
  return kept;
}

export const containsPiece = (ranges, piece) => ranges.some(([first, last]) => first <= piece && piece <= last);

export function takePieces(ranges, quantity) {
  const taken = [];
  for (const [first, last] of ranges) {
    if (quantity <= 0) break;
    const end = Math.min(last, first + quantity - 1);
    taken.push([first, end]);
    quantity -= end - first + 1;
  }
  return taken;
}

export function validatePieceRanges(ranges, issued) {
  if (!Array.isArray(ranges) || !ranges.length) throw new Error('Select at least one issued piece to return.');
  if (ranges.some(range => !Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger) ||
    range[0] < 1 || range[1] < range[0] || range[1] > issued)) {
    throw new Error('The selection contains an invalid piece number for this Stock Out line.');
  }
  const merged = mergePieces(ranges);
  if (countPieces(merged) !== countPieces(ranges)) throw new Error('Select each issued piece only once.');
  return merged;
}

export function* pieceNumbers(ranges) {
  for (const [first, last] of ranges) {
    for (let piece = first; piece <= last; piece++) yield piece;
  }
}

export function formatPieceRanges(ranges, limit = 12) {
  if (!ranges?.length) return '—';
  const shown = ranges.slice(0, limit).map(([first, last]) => first === last ? String(first) : first + '–' + last);
  return shown.join(', ') + (ranges.length > limit ? ' …' : '');
}

export const returnPieceLabel = row => row.pieceRanges?.length ? formatPieceRanges(row.pieceRanges) : String(row.piece ?? '—');
