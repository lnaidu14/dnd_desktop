import { expect, test } from "vitest";
import { gridExceedsLimit, gridSizeError } from "./gridLimits";

test("accepts at most 5,000 cells and rejects invalid sizes", () => {
  expect(gridSizeError(10, 5000, 100)).toBeNull();
  expect(gridSizeError(9, 5000, 100)).toContain("5,000");
  expect(gridSizeError("", 5000, 100)).toContain("positive whole number");
  expect(gridSizeError(0, 5000, 100)).toContain("positive whole number");
  expect(gridSizeError(1.5, 5000, 100)).toContain("positive whole number");
  expect(gridExceedsLimit(50, 100)).toBe(false);
  expect(gridExceedsLimit(51, 100)).toBe(true);
  expect(gridExceedsLimit(Infinity, 100)).toBe(true);
});
