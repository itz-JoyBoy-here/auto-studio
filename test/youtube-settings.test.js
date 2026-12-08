import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../src/config.js";
import { defaultBrains } from "../src/brain.js";
import { runDailyPick } from "../src/picks.js";
import { applyDraftDecision } from "../src/autopilot.js";
import {
  createCrossPostsForDraft,
  defaultYouTubeSettings,
  updateYouTubeSettings,
  validateYouTubeSettings,
  YOUTUBE_VISIBILITIES,
  DEFAULT_YOUTUBE_VISIBILITY,
} from "../src/crosspost.js";
import { addConnection } from "../src/connections.js";

const atNoon = new Date(2026, 11, 8, 12, 0);

async function freshDrafts() {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null, posted: [] };
  await runDailyPick(state, config, defaultBrains());
  return state;
}

test("YouTube defaults: visibility unlisted, not made for kids, title + description from platform copy", () => {
  assert.equal(DEFAULT_YOUTUBE_VISIBILITY, "unlisted");
  assert.deepEqual(YOUTUBE_VISIBILITIES, ["unlisted", "public", "private"]);
  const settings = defaultYouTubeSettings({ title: "My title", description: "My description" });
  assert.equal(settings.visibility, "unlisted");
  assert.equal(settings.madeForKids, false);
  assert.equal(settings.title, "My title");
  assert.equal(settings.description, "My description");
});

test("createCrossPostsForDraft always gives the YouTube record settings defaulting to unlisted", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
  const records = createCrossPostsForDraft(state, draft, { scheduledFor: draft.scheduledFor, connections: [] });
  const yt = records.find((r) => r.platform === "youtube");
  const ig = records.find((r) => r.platform === "instagram");
  assert.equal(yt.status, "scheduled");
  assert.equal(yt.settings.visibility, "unlisted");
  assert.equal(yt.settings.madeForKids, false);
  assert.equal(yt.settings.title, draft.title);
  assert.ok(yt.settings.description.length > 0);
  // Instagram records carry no YouTube settings.
  assert.equal(ig.settings, undefined);

  // Post-now records carry the same defaults.
  const state2 = await freshDrafts();
  const draft2 = state2.drafts[0];
  applyDraftDecision(draft2, "post-now", config.postingTimes, atNoon);
  const yt2 = createCrossPostsForDraft(state2, draft2, { scheduledFor: null, connections: [] }).find((r) => r.platform === "youtube");
  assert.equal(yt2.status, "simulated-posted");
  assert.equal(yt2.settings.visibility, "unlisted");
});

test("YouTube settings update while scheduled; refused once simulated-posted", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
  const yt = createCrossPostsForDraft(state, draft, { scheduledFor: draft.scheduledFor, connections: [] }).find(
    (r) => r.platform === "youtube",
  );
  const updated = updateYouTubeSettings(yt, { visibility: "public", madeForKids: true, title: "New title" });
  assert.equal(updated.ok, true);
  assert.equal(yt.settings.visibility, "public");
  assert.equal(yt.settings.madeForKids, true);
  assert.equal(yt.settings.title, "New title");
  // Untouched fields survive a partial update.
  assert.ok(yt.settings.description.length > 0);

  // Once simulated-posted the settings are locked.
  const state2 = await freshDrafts();
  const draft2 = state2.drafts[0];
  applyDraftDecision(draft2, "post-now", config.postingTimes, atNoon);
  const posted = createCrossPostsForDraft(state2, draft2, { scheduledFor: null, connections: [] }).find(
    (r) => r.platform === "youtube",
  );
  const refused = updateYouTubeSettings(posted, { visibility: "public" });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /scheduled/);
  assert.equal(posted.settings.visibility, "unlisted");

  // Skipped records are locked too, and non-YouTube records have no settings.
  const ig = createCrossPostsForDraft(state2, draft2, { scheduledFor: null, connections: [] }).find(
    (r) => r.platform === "instagram",
  );
  assert.equal(updateYouTubeSettings(ig, { visibility: "public" }).ok, false);
});

test("invalid YouTube settings are refused and leave the record unchanged", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  applyDraftDecision(draft, "approve", config.postingTimes, atNoon);
  const yt = createCrossPostsForDraft(state, draft, { scheduledFor: draft.scheduledFor, connections: [] }).find(
    (r) => r.platform === "youtube",
  );
  assert.equal(validateYouTubeSettings({ visibility: "everyone" }).ok, false);
  assert.equal(validateYouTubeSettings({ madeForKids: "yes" }).ok, false);
  const refused = updateYouTubeSettings(yt, { visibility: "everyone" });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /unlisted, public or private/);
  assert.equal(yt.settings.visibility, "unlisted");
});

// --- Least-access scope enforcement in cross-posting ---

test("a connected account without the post scope gets a skipped record, never a post", async () => {
  const state = await freshDrafts();
  const draft = state.drafts[0];
  // The connection must be for the draft's niche — scope is checked
  // against the channel the draft would actually post to.
  const { list } = addConnection([], { platform: "youtube", niche: draft.niche, accountName: "Chan" });
  // Strip the upload scope from the (simulated) connection.
  list[0].scopes = ["youtube:view-channel"];
  applyDraftDecision(draft, "post-now", config.postingTimes, atNoon);
  const records = createCrossPostsForDraft(state, draft, { scheduledFor: null, connections: list });
  const yt = records.find((r) => r.platform === "youtube");
  const ig = records.find((r) => r.platform === "instagram");
  assert.equal(yt.status, "skipped");
  assert.match(yt.reason, /youtube:upload-shorts/);
  // The other platform is unaffected.
  assert.equal(ig.status, "simulated-posted");
});
