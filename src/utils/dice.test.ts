import { afterEach, describe, expect, test, vi } from "vitest";
import { rollDice, rollMultipleDice } from "./dice";

describe("dice utilities", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("rolls within the die's range", () => {
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0).mockReturnValueOnce(0.999999);

    expect(rollDice(4)).toBe(1);
    expect(rollDice(4)).toBe(4);
  });

  test("sums multiple dice and applies positive or negative modifiers", () => {
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.999999)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.999999);

    const positive = rollMultipleDice({
      dieType: 6,
      count: 3,
      modifier: 2,
    });
    const negative = rollMultipleDice({
      dieType: 6,
      count: 2,
      modifier: -3,
    });

    expect(positive.rolls).toEqual([1, 4, 6]);
    expect(positive.total).toBe(13);
    expect(negative.rolls).toEqual([4, 6]);
    expect(negative.total).toBe(7);
  });

  test("keeps the higher d20 for advantage and the lower for disadvantage", () => {
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0.2)
      .mockReturnValueOnce(0.7)
      .mockReturnValueOnce(0.2)
      .mockReturnValueOnce(0.7);

    const advantage = rollMultipleDice({
      dieType: 20,
      count: 1,
      modifier: 3,
      mode: "advantage",
    });
    const disadvantage = rollMultipleDice({
      dieType: 20,
      count: 1,
      modifier: -1,
      mode: "disadvantage",
    });

    expect(advantage.rolls).toEqual([5, 15]);
    expect(advantage.keptRoll).toBe(15);
    expect(advantage.total).toBe(18);
    expect(disadvantage.keptRoll).toBe(5);
    expect(disadvantage.total).toBe(4);
  });

  test("combines bonus dice with the kept d20 while retaining its natural result", () => {
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0).mockReturnValueOnce(0.35)
      .mockReturnValueOnce(0.5).mockReturnValueOnce(0.75);
    const result = rollMultipleDice({
      dieType: 20, count: 1, modifier: -1, mode: "advantage",
      bonusDice: { dieType: 4, count: 2, sign: 1 },
    });
    expect(result).toMatchObject({
      rolls: [1, 8], keptRoll: 8, rawTotal: 8, modifier: -1, total: 14,
      isCritFailure: false, bonusDice: { dieType: 4, count: 2, sign: 1, rolls: [3, 4] },
    });
  });

  test("subtracts penalty dice from the total without changing the natural roll", () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.55).mockReturnValueOnce(0.5);
    const result = rollMultipleDice({
      dieType: 20, count: 1, bonusDice: { dieType: 4, count: 1, sign: -1 },
    });
    expect(result.rawTotal).toBe(12);
    expect(result.total).toBe(9);
    expect(result.bonusDice?.rolls).toEqual([3]);
  });

  test("rejects invalid counts and advantage on non-d20 rolls", () => {
    expect(() =>
      rollMultipleDice({ dieType: 6, count: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      rollMultipleDice({
        dieType: 6,
        count: 1,
        mode: "advantage",
      }),
    ).toThrow(RangeError);
  });
});
