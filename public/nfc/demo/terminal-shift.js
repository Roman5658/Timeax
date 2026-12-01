// Isolated rehearsal. No network, persistence, card IDs or real attendance.
export function rehearsal(mode, now = Date.now) {
  if (!['terminal', 'worker'].includes(mode)) throw new TypeError('Unknown mode');
  const people = new Map(mode === 'terminal' ? [['anna', 'Анна (демо)'], ['maks', 'Макс (демо)']] : [['me', 'Моя смена (демо)']]);
  const open = new Map(), completed = new Map();
  let pending = null, revision = 0;
  const clear = () => { pending = null; };
  const current = () => {
    if (pending && now() >= pending.expires) clear();
    return pending;
  };
  return {
    current, clear,
    shift(id) { return { start: open.get(id) ?? null, last: completed.get(id) ?? null }; },
    scan(id) {
      if (current() || !people.has(id)) return null;
      pending = Object.freeze({ revision: ++revision, id, label: people.get(id), action: open.has(id) ? 'end' : 'start', expires: now() + 12000 });
      return pending;
    },
    record(rev) {
      const offer = current();
      if (!offer || offer.revision !== rev) return null;
      clear();
      const at = now();
      if (offer.action === 'start') open.set(offer.id, at);
      else {
        completed.set(offer.id, Object.freeze({ start: open.get(offer.id), end: at }));
        open.delete(offer.id);
      }
      return Object.freeze({ action: offer.action, at });
    }
  };
}
