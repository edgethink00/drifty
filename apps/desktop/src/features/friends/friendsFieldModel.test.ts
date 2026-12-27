import { describe, expect, it } from "vitest";
import { shareTiles } from "./friendsFieldModel";

describe("shareTiles", () => {
  it("gives each person their share and keeps every tile inside the box", () => {
    for (const weights of [[5], [3, 2], [82, 25, 15, 14, 13, 12, 10, 8, 7, 6, 2, 1]]) {
      const tiles = shareTiles(weights, 960, 600, 0);
      const total = weights.reduce((sum, value) => sum + value, 0);
      expect(tiles.map((tile) => tile.index)).toEqual(weights.map((_, index) => index));
      for (const tile of tiles) {
        expect((tile.width * tile.height) / (960 * 600)).toBeCloseTo(weights[tile.index]! / total, 6);
        expect(tile.x + tile.width).toBeLessThanOrEqual(960.001);
        expect(tile.y + tile.height).toBeLessThanOrEqual(600.001);
      }
    }
  });
});
