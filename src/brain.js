// Brains — per-page style profiles + one central designer brain.
// Data-driven JSON, zero dependencies. Brains are loaded from
// data/brains.json (seeded from the fixture pages on first run) and are
// used when a draft's script is written, so each draft carries its
// page's style plus the shared brand guidelines.
//
// NOTE on evidence: "Brains" was reel-only evidence on Katran's side,
// not website-confirmed (see docs/KATRAN_EVIDENCE.md). This module is
// our own implementation of the described idea — a style profile per
// page and shared guidelines — not a copy of any Katran internals.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const brainsFile = join(dataDir, "brains.json");

// Seeded from the fixture pages in data/seed-reels.json: the hooks that
// actually worked there, and the tone each page's winning reels use.
// Edit data/brains.json to teach a page a new style — no code changes.
export function defaultBrains() {
  return {
    designer: {
      name: "Designer brain",
      brandGuidelines: [
        "Hook in the first 6 seconds — say the payoff before the setup.",
        "Plain words, no jargon; one idea per reel.",
        "9:16 vertical; the creator's real voice only, no AI voice.",
        "End with one clear takeaway the viewer can act on today.",
      ],
      formats: ["Explainer", "List", "Story"],
      competitorNotes: [
        "Pages that win in this niche lead with a rupee number, not a definition.",
        "Lists work when each item is one line; stories work when the number comes first.",
      ],
    },
    pages: {
      "@financewala": {
        handle: "@financewala",
        tone: "Plain-spoken, rupee-first, like explaining to a friend over chai.",
        formats: ["Explainer", "List", "Story"],
        hooksThatWorked: [
          "Your salary didn't shrink. Your money did.",
          "50% needs. 30% wants. 20% future you.",
          "One hundred rupees. Every single day.",
        ],
        notes: "Leads with the salary/inflation pain point; short sentences.",
      },
      "@moneymind": {
        handle: "@moneymind",
        tone: "Quick maths, direct comparisons, no fluff.",
        formats: ["Explainer", "List"],
        hooksThatWorked: [
          "Five minutes of maths, years of difference.",
          "Three traps, one card.",
        ],
        notes: "Wins on head-to-head comparisons (EMI vs SIP, card traps).",
      },
    },
  };
}

export function loadBrains() {
  if (!existsSync(brainsFile)) {
    const brains = defaultBrains();
    saveBrains(brains);
    return brains;
  }
  try {
    return { ...defaultBrains(), ...JSON.parse(readFileSync(brainsFile, "utf8")) };
  } catch {
    return defaultBrains();
  }
}

export function saveBrains(brains) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(brainsFile, JSON.stringify(brains, null, 2));
}

// Fallback for a page with no brain yet: the designer brain's defaults.
export function getPageBrain(brains, handle) {
  return brains.pages?.[handle] ?? {
    handle,
    tone: "Plain-spoken, one idea, no jargon.",
    formats: brains.designer?.formats ?? ["Explainer", "List", "Story"],
    hooksThatWorked: [],
    notes: "No style profile yet — using the shared brand guidelines.",
  };
}

// Write a draft script for a pick, in the page's style and inside the
// central guidelines. Deterministic template, not generated prose: the
// hook and title come from the picked reel, the beats follow its shape.
// Returns { text, beats, style } — the draft stores all three.
export function writeScript(pick, pageBrain, designerBrain) {
  const hook = pick.hook || pick.title;
  const guidelines = designerBrain?.brandGuidelines ?? [];
  const beatsByFormat = {
    Explainer: [
      `Hook (first 6 seconds): ${hook}`,
      "The problem in one line — what it costs you.",
      "The number that proves it.",
      "What to do instead, in one step.",
      "Takeaway: one thing to do today.",
    ],
    List: [
      `Hook (first 6 seconds): ${hook}`,
      "Item one — the biggest one first.",
      "Item two — the one people miss.",
      "Item three — the quick win.",
      "Takeaway: one thing to do today.",
    ],
    Story: [
      `Hook (first 6 seconds): ${hook}`,
      "The setup — one small number, every day.",
      "The turn — what it adds up to.",
      "Takeaway: one thing to do today.",
    ],
  };
  const beats = beatsByFormat[pick.format] ?? beatsByFormat.Explainer;
  const text = [
    `${hook}`,
    `This is about: ${pick.title}.`,
    ...beats.slice(1),
  ].join(" ");
  return {
    text,
    beats,
    style: {
      page: pageBrain.handle,
      tone: pageBrain.tone,
      formats: pageBrain.formats,
      guidelines,
    },
  };
}
