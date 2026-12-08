import { describe, expect, test } from "vitest";
import { calculateMovementDistance } from "./movement";

describe("calculateMovementDistance", () => {
  test("measures each grid square as five feet", () => {
    const path = Array.from({ length: 6 }, (_, index) => ({
      row: 0,
      col: index + 1,
    }));

    expect(calculateMovementDistance(path)).toBe(30);
  });
});
