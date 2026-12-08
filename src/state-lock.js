// In-process state-mutation queue.
//
// The bug it fixes: every request handler and the scheduler tick did
// loadState() → mutate → saveState() independently, so two of them
// overlapping in time each worked from the same stale snapshot and
// the last save overwrote the first one's work — e.g. a scheduler
// tick that changed nothing saved its pre-approval snapshot over an
// approve POST's streak increment (streak 2/10 → 1/10 after an
// approval). Serializing every load→mutate→save through this one
// promise chain means a later writer always loads what the earlier
// writer saved.
//
// All mutating routes (POST/PATCH), the scheduler tick, the first-boot
// make and the render completion callbacks run through withStateLock;
// GET routes stay unlocked (read-only — they load a fresh snapshot
// and never save). A failing step never breaks the chain: the error
// still reaches its own caller, and the next waiter runs anyway.
// Zero dependencies, ~15 lines.
let stateQueue = Promise.resolve();

export function withStateLock(fn) {
  const run = stateQueue.then(fn, fn);
  // Swallow for the chain only — `run` itself still rejects to its caller.
  stateQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
