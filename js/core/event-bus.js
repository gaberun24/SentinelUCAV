// Pub/sub event bus for decoupled module communication
const listeners = new Map();

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, []);
  listeners.get(event).push(fn);
  return () => off(event, fn);
}

export function off(event, fn) {
  const fns = listeners.get(event);
  if (fns) listeners.set(event, fns.filter(f => f !== fn));
}

export function emit(event, data) {
  const fns = listeners.get(event);
  if (fns) fns.forEach(fn => fn(data));
}

export function clear() {
  listeners.clear();
}
