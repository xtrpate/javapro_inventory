import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

const prefix = 'javapro.inventory.draft.v1.';

export function readDraft(key) {
  try { return JSON.parse(sessionStorage.getItem(prefix + key)); }
  catch { return null; }
}

export function writeDraft(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(prefix + key);
    else sessionStorage.setItem(prefix + key, JSON.stringify(value));
  } catch { /* Form state remains usable if browser storage is unavailable. */ }
}

export function clearDrafts() {
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch { /* Browser storage may be unavailable. */ }
}

export function useDraftState(key, initialize) {
  const initialValue = () => typeof initialize === 'function' ? initialize() : initialize;
  const [value, setValue] = useState(() => readDraft(key) ?? initialValue());
  const current = useRef(value);
  function update(nextValue) {
    const next = typeof nextValue === 'function' ? nextValue(current.current) : nextValue;
    current.current = next;
    writeDraft(key, next);
    setValue(next);
  }
  function clear(next = initialValue()) {
    current.current = next;
    writeDraft(key, null);
    setValue(next);
  }
  return [value, update, clear];
}

export function useDraftParams(key) {
  const [route, setRoute] = useSearchParams();
  const [remembered, keep] = useDraftState(key, '');
  const params = route.size ? route : new URLSearchParams(remembered);
  return [params, (update, options) => {
    const value = typeof update === 'function' ? update(params) : update;
    const next = new URLSearchParams(value);
    keep(next.toString());
    setRoute(next, options);
  }];
}
