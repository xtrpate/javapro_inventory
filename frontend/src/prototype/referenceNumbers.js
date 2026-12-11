const prefixes = ['IN','OUT','RET','REM','SCR','META','IMP'];
const collections = ['movements','remnantIssues','returns','materialEvents','imports'];
const pattern = /^([A-Z]+)-(\d+)$/i;
const limit = 999999;

function sequence(value) {
  const result = typeof value === 'number' ? value : /^\d+$/.test(String(value)) ? Number(value) : NaN;
  return Number.isSafeInteger(result) && result >= 0 ? result : 0;
}

export function reconcileReferences(data) {
  const counters = Object.fromEntries(prefixes.map(prefix => [prefix,sequence(data.referenceCounters?.[prefix])]));
  counters.REM = Math.max(counters.REM,sequence(data.remnantSequence));
  const values = [...collections.flatMap(key => (data[key] ?? []).map(row => row.reference)),
    ...(data.remnants ?? []).map(row => row.code)];
  for (const value of values) {
    const match = pattern.exec(String(value ?? '').trim());
    if (!match) continue;
    const prefix = match[1].toUpperCase();
    if (Object.hasOwn(counters,prefix)) counters[prefix] = Math.max(counters[prefix],sequence(match[2]));
  }
  return counters;
}

export function nextReference(data, prefix, offset = 1) {
  if (!prefixes.includes(prefix) || !Number.isSafeInteger(offset) || offset < 1) throw new Error('Invalid reference sequence.');
  const value = (data.referenceCounters?.[prefix] ?? reconcileReferences(data)[prefix]) + offset;
  if (value > limit) throw new Error('The ' + prefix + ' reference sequence is exhausted.');
  return prefix + '-' + String(value).padStart(6,'0');
}

export function transactionReference(data, prefix, requestId) {
  if (typeof requestId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(requestId)) {
    throw new Error('This form is missing its transaction ID. Open a new form.');
  }
  if (collections.some(key => (data[key] ?? []).some(row => row.requestId === requestId))) {
    throw new Error('This transaction was already recorded. Open a new form.');
  }
  return nextReference(data,prefix);
}
