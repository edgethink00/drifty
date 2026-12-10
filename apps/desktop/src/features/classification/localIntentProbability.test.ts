import { describe, expect, it } from "vitest";

import { intentProbabilitiesById, withIntentProbabilityConfidence } from "./localIntentProbability";

function tokens(parts: ReadonlyArray<readonly [string, number]>) {
  return parts.map(([token, probability]) => ({ token, logprob: Math.log(probability) }));
}

const answer = tokens([
  ['{"results":[{"id":"', 1], ["seg-1", 1], ['","intent":"', 1], ["le", 0.97], ["isure", 1],
  ['","category":"entertainment","confidence":0.75},{"id":"', 1], ["seg-2", 1], ['","intent":"', 1], ["work", 0.99], ["_support", 1],
  ['","category":"work","confidence":0.75},{"id":"', 1], ["seg-3", 1], ['","intent":"', 1], ["le", 0.6], ["isure", 1],
  ['","category":"entertainment","confidence":0.75}]}', 1],
]);

describe("intent token probability", () => {
  it("reads the first intent token probability for each result id", () => {
    const probabilities = intentProbabilitiesById(answer);
    expect(probabilities.get("seg-1")).toBeCloseTo(0.97);
    expect(probabilities.get("seg-2")).toBeCloseTo(0.99);
    expect(probabilities.get("seg-3")).toBeCloseTo(0.6);
  });

  it("raises confidence only for confident non-work intents", () => {
    const results = [
      { id: "seg-1", intent: "leisure", confidence: 0.75 },
      { id: "seg-2", intent: "work_support", confidence: 0.75 },
      { id: "seg-3", intent: "leisure", confidence: 0.75 },
      { id: "seg-4", intent: "leisure", confidence: 0.75 },
    ];
    expect(withIntentProbabilityConfidence(results, intentProbabilitiesById(answer))).toEqual([
      { id: "seg-1", intent: "leisure", confidence: 0.97 },
      { id: "seg-2", intent: "work_support", confidence: 0.75 },
      { id: "seg-3", intent: "leisure", confidence: 0.75 },
      { id: "seg-4", intent: "leisure", confidence: 0.75 },
    ]);
  });

  it("ignores missing or malformed probability data", () => {
    const results = [{ id: "seg-1", intent: "leisure", confidence: 0.75 }];
    expect(intentProbabilitiesById(undefined).size).toBe(0);
    expect(intentProbabilitiesById([{ token: 1 }]).size).toBe(0);
    expect(withIntentProbabilityConfidence(results, new Map())).toEqual(results);
  });
});
