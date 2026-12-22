// Per-install state, shared by the two interface languages. Never infer a rating.
const key = 'garden.parentReviews.v1';
export function reviewPolicy(storage, now = Date.now) {
  let busy = false;
  function read() {
    try { return JSON.parse(storage().getItem(key)); } catch { return null; }
  }
  function write(record) {
    try { storage().setItem(key, JSON.stringify(record)); return true; }
    catch { return false; }
  }
  const prior = read();
  if (!prior) write({first: now()});
  else if (!prior.returned) write({...prior, returned: true});
  return {
    completed() {
      const state = read();
      if (state && !state.completed) write({...state, completed: true});
    },
    async run(manual, active, send) {
      if (busy || !active()) return false;
      const state = read();
      if (!manual && (!state?.returned || !state.completed || state.asked ||
          !Number.isFinite(state.first) || now() - state.first < 86400000 ||
          !write({...state, asked: true}))) return false;
      busy = true;
      try {
        const ok = (await send({manual}))?.ok === true;
        if (ok && manual) write({...read(), asked: true});
        return ok;
      } catch { return false; }
      finally { busy = false; }
    }
  };
}
