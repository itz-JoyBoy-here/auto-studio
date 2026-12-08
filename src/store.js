// Tiny JSON-file store. The only module that touches the disk for state.
// Everything else works with plain objects, so swapping this for a real
// database later means changing this file, not the app.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const stateFile = join(dataDir, "state.json");

export function defaultState() {
  return {
    picks: [],
    drafts: [],
    approvalsInRow: 0,
    autopilot: false,
    lastRunAt: null,
  };
}

export function loadState() {
  if (!existsSync(stateFile)) return defaultState();
  try {
    return { ...defaultState(), ...JSON.parse(readFileSync(stateFile, "utf8")) };
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
}
