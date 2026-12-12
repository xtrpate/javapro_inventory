import { useId, useRef, useState } from 'react';

export function useFieldValidation() {
  const form = useRef(null);
  const id = useId();
  const [error, setError] = useState(null);

  function invalid(name, message) {
    setError({ name, message });
    requestAnimationFrame(() => form.current?.elements.namedItem(name)?.focus());
  }

  return {
    form, invalid,
    clear: () => setError(null),
    clearField: event => { if (event.target.name === error?.name) setError(null); },
    input: name => ({ name, 'aria-invalid': error?.name === name || undefined,
      'aria-describedby': error?.name === name ? id : undefined }),
    message: name => error?.name === name ? <small id={id} className="field-error" role="alert">{error.message}</small> : null,
  };
}

export function textError(value, label, max, required = false) {
  const length = value.trim().length;
  if (!length && required) return 'Enter ' + label.toLowerCase() + '.';
  if (length > max) return label + ' must contain at most ' + max + ' characters.';
}

export function wholeNumber(value, min, max) {
  return (min < 0 ? /^-?\d+$/ : /^\d+$/).test(value) && Number(value) >= min && Number(value) <= max;
}

export function calendarDate(value, min, max) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < min || value > max) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function usernameError(value) {
  return textError(value, 'Username', 80, true) ||
    (!/^[a-z0-9._-]+$/i.test(value.trim()) ? 'Use letters, numbers, dots, underscores, or hyphens.' : undefined);
}

export function passwordError(value, creating = false) {
  if (!value || value.length > 128 || (creating && value.length < 12)) {
    return creating ? 'Use a password with 12 to 128 characters.' : 'Enter your password (up to 128 characters).';
  }
}
