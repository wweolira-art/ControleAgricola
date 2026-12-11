const active = new Set<AbortController>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function beginQuery() {
  const controller = new AbortController();
  active.add(controller); notify();
  return {
    signal: controller.signal,
    finish: () => { if (active.delete(controller)) notify(); },
  };
}

export function cancelQueries() {
  const queries = [...active];
  active.clear(); notify();
  for (const controller of queries) controller.abort();
}

export function subscribeQueries(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function activeQueryCount() { return active.size; }
