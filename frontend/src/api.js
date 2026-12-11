import { useEffect, useState } from 'react';

export async function api(path, { body, headers, ...options } = {}) {
  const raw = body instanceof Blob;
  const isStartupRequest = path === '/session' || path === '/health/ready' || path === '/health/database';
  const signal = isStartupRequest
    ? AbortSignal.any([AbortSignal.timeout(10000), ...(options.signal ? [options.signal] : [])])
    : options.signal;
  let response;
  try {
    response = await fetch('/api' + path, {
      ...options, signal,
      body: body === undefined || raw ? body : JSON.stringify(body),
      headers: { ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (signal?.reason?.name === 'TimeoutError') throw new Error('The inventory service timed out. Try again.', { cause: error });
    throw new Error('Cannot reach the inventory service. Check that the backend is running and try again.', { cause: error });
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const fallback = response.status >= 500
      ? 'The inventory service is unavailable. Check that the backend is running and try again.'
      : 'The request failed. Please try again.';
    const error = new Error(payload.error || fallback);
    error.status = response.status;
    if (error.status === 401 && path !== '/session') window.dispatchEvent(new Event('inventory-session-expired'));
    throw error;
  }
  return response.status === 204 ? undefined : response.json();
}

export function useData(path) {
  const [version, setVersion] = useState(0);
  const key = path + ':' + version;
  const [result, setResult] = useState({ key: null });
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(data => setResult({ key, data })).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: error.message });
    });
    return () => controller.abort();
  }, [path, key]);
  return { ...(result.key === key ? result : {}), retry: () => setVersion(previous => previous + 1) };
}
