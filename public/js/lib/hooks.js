// A tiny list of listeners. The views announce what they just showed (emit); other code can react (on).
const listeners = new Map();

export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, []);
  listeners.get(name).push(fn);
}

export function emit(name, detail) {
  for (const fn of listeners.get(name) || []) {
    try {
      fn(detail);
    } catch (err) {
      console.error(err); // one listener failing must not break the page
    }
  }
}
