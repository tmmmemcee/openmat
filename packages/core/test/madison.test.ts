import { describe, expect, it } from "vitest";
import { DEFAULT_GROUPING_OPTIONS, USAW_KIDS_DIVISIONS, evaluateGroup, groupWrestlers, type GroupingEntry } from "../src/index.js";

let seq = 0;
const kid = (weight: number, division = "10U", extra: Partial<GroupingEntry> = {}): GroupingEntry => ({
  id: `w${++seq}`,
  name: `Kid ${seq}`,
  weight,
  division,
  ...extra,
});

const weights = (g: { members: GroupingEntry[] }) => g.members.map((m) => m.weight);

describe("groupWrestlers", () => {
  it("makes even groups of 4 within 10%", () => {
    const entries = [60, 61, 62, 63, 70, 71, 72, 74].map((w) => kid(w));
    const { groups, unplaced } = groupWrestlers(entries, USAW_KIDS_DIVISIONS);
    expect(unplaced).toEqual([]);
    expect(groups.map(weights)).toEqual([
      [60, 61, 62, 63],
      [70, 71, 72, 74],
    ]);
    expect(groups.every((g) => g.flags.length === 0)).toBe(true);
    expect(groups.map((g) => g.id)).toEqual(["10U-01", "10U-02"]);
  });

  it("keeps age divisions separate", () => {
    const entries = [kid(60, "8U"), kid(61, "8U"), kid(62, "8U"), kid(60, "10U"), kid(61, "10U"), kid(62, "10U")];
    const { groups } = groupWrestlers(entries, USAW_KIDS_DIVISIONS);
    expect(groups.map((g) => g.division)).toEqual(["8U", "10U"]);
    expect(groups.every((g) => g.members.every((m) => m.division === g.division))).toBe(true);
  });

  it("never leaves a kid alone and flags an outlier instead", () => {
    const entries = [60, 61, 62, 63, 64, 65, 90].map((w) => kid(w));
    const { groups } = groupWrestlers(entries, USAW_KIDS_DIVISIONS);
    expect(groups.every((g) => g.members.length > 1)).toBe(true);
    const heavy = groups.find((g) => weights(g).includes(90))!;
    expect(heavy.flags.some((f) => f.type === "weight-spread")).toBe(true);
  });

  it("prefers balanced sizes when tolerance allows", () => {
    // 10 kids tightly packed: 4+3+3 or 3+3+4 (sizes within 3..5), not 5+5 sizes off target.
    const entries = [50, 50.5, 51, 51.5, 52, 52.5, 53, 53.5, 54, 54.5].map((w) => kid(w));
    const sizes = groupWrestlers(entries, USAW_KIDS_DIVISIONS).groups.map((g) => g.members.length);
    expect(sizes.reduce((a, b) => a + b)).toBe(10);
    expect(sizes.every((s) => s >= 3 && s <= 5)).toBe(true);
  });

  it("prefers groups of the target size over slightly tighter smaller groups", () => {
    // 12 kids from 70 to 76.6 lb: three groups of 4 are all within 10%; four groups of 3 would be tighter.
    const entries = Array.from({ length: 12 }, (_, i) => kid(70 + i * 0.6));
    const sizes = groupWrestlers(entries, USAW_KIDS_DIVISIONS).groups.map((g) => g.members.length);
    expect(sizes).toEqual([4, 4, 4]);
  });

  it("respects a spread floor for very light kids", () => {
    // 40 -> 44 is 10% (ok). 40 -> 45 is 12.5%, over 10% but within a 5 lb floor.
    const entries = [40, 42, 43, 45].map((w) => kid(w, "8U"));
    const strict = groupWrestlers(entries, USAW_KIDS_DIVISIONS, { minSize: 2, targetSize: 4 });
    const floored = groupWrestlers(entries, USAW_KIDS_DIVISIONS, { minSize: 2, targetSize: 4, spreadFloor: 5 });
    expect(floored.groups).toHaveLength(1);
    expect(floored.groups[0]!.flags).toEqual([]);
    expect(strict.groups.flatMap((g) => g.flags).length + strict.groups.length).toBeGreaterThan(1);
  });

  it("bumps a kid up an age division and flags it", () => {
    const young = kid(62, "8U", { bumpAge: 1 });
    const entries = [young, kid(60), kid(61), kid(63)];
    const { groups } = groupWrestlers(entries, USAW_KIDS_DIVISIONS);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.division).toBe("10U");
    expect(groups[0]!.flags).toContainEqual({ type: "wrestling-up-age", wrestlerId: young.id, from: "8U", to: "10U" });
  });

  it("bumps a kid up a weight group and flags it without counting them in the spread", () => {
    const light = kid(61, "10U", { bumpWeight: 1 });
    const entries = [light, ...[60, 61, 62, 63, 70, 71, 72, 73].map((w) => kid(w))];
    const { groups } = groupWrestlers(entries, USAW_KIDS_DIVISIONS);
    const heavy = groups.find((g) => g.members.some((m) => m.id === light.id))!;
    expect(heavy.number).toBe(2);
    expect(heavy.flags).toContainEqual({ type: "wrestling-up-weight", wrestlerId: light.id, groupsUp: 1 });
    expect(heavy.flags.some((f) => f.type === "weight-spread")).toBe(false);
  });

  it("refuses to move anyone down", () => {
    expect(() => groupWrestlers([kid(60, "10U", { bumpAge: -1 })], USAW_KIDS_DIVISIONS)).toThrow(/never down/);
    expect(() => groupWrestlers([kid(60, "10U", { bumpWeight: -1 })], USAW_KIDS_DIVISIONS)).toThrow(/never down/);
  });

  it("reports kids who can't be bumped instead of dropping them silently", () => {
    const tooOld = kid(100, "14U", { bumpAge: 1 });
    const tooHeavy = kid(80, "10U", { bumpWeight: 1 });
    const { unplaced } = groupWrestlers([tooOld, tooHeavy, kid(79), kid(80), kid(81)], USAW_KIDS_DIVISIONS);
    expect(unplaced.map((u) => [u.entry.id, u.reason])).toEqual([
      [tooOld.id, "no-older-division"],
      [tooHeavy.id, "no-heavier-group"],
    ]);
  });

  it("handles the classic Madison example sizes quickly", () => {
    const entries = Array.from({ length: 1000 }, (_, i) => kid(50 + (i % 200) * 0.5 + (i % 7) * 0.1));
    const t = performance.now();
    const { groups } = groupWrestlers(entries, USAW_KIDS_DIVISIONS);
    expect(performance.now() - t).toBeLessThan(500);
    expect(groups.reduce((n, g) => n + g.members.length, 0)).toBe(1000);
  });
});

describe("skill-aware grouping", () => {
  it("moves a split to keep similar skill together when weights allow either split", () => {
    // By weight alone, 60/60.2/60.4 + 61.5/63 is slightly tighter. The three
    // heavier kids are all experienced, so with skill the split moves by one.
    const k = (w: number, skill: number) => kid(w, "10U", { skill });
    const entries = [k(60, 900), k(60.2, 900), k(60.4, 1400), k(61.5, 1400), k(63, 1400)];
    const opts = { targetSize: 2, minSize: 2, maxSize: 3 };
    const byWeight = groupWrestlers(entries.map(({ skill: _s, ...e }) => e), USAW_KIDS_DIVISIONS, opts);
    const bySkill = groupWrestlers(entries, USAW_KIDS_DIVISIONS, opts);
    expect(byWeight.groups.map((g) => g.members.map((m) => m.weight))).toEqual([
      [60, 60.2, 60.4],
      [61.5, 63],
    ]);
    expect(bySkill.groups.map((g) => g.members.map((m) => m.weight))).toEqual([
      [60, 60.2],
      [60.4, 61.5, 63],
    ]);
  });

  it("never breaks the weight rules to match skill", () => {
    const entries = [kid(50, "10U", { skill: 1400 }), kid(51, "10U", { skill: 900 }), kid(70, "10U", { skill: 1400 }), kid(71, "10U", { skill: 900 })];
    const { groups } = groupWrestlers(entries, USAW_KIDS_DIVISIONS, { targetSize: 2, minSize: 2, maxSize: 2 });
    expect(groups.map((g) => g.members.map((m) => m.weight))).toEqual([
      [50, 51],
      [70, 71],
    ]);
  });
});

describe("maxSize is a hard cap, bumps included", () => {
  it("never makes a group larger than maxSize when wrestlers bump up in weight", () => {
    // Regression: bumped wrestlers used to be appended after the DP partition
    // with no size check, silently producing groups of 7 under a limit of 5.
    const entries = [40, 41, 42, 43, 44, 45, 46, 47, 48].map((w) => kid(w));
    const bumped = [kid(50, "10U", { bumpWeight: 2 }), kid(51, "10U", { bumpWeight: 2 })];
    const { groups, unplaced } = groupWrestlers([...entries, ...bumped], USAW_KIDS_DIVISIONS);
    expect(groups.every((g) => g.members.length <= DEFAULT_GROUPING_OPTIONS.maxSize)).toBe(true);
    // Bumpers are either placed or reported — never silently oversized.
    const placed = new Set(groups.flatMap((g) => g.members.map((m) => m.id)));
    for (const b of bumped) {
      if (!placed.has(b.id)) expect(unplaced.some((u) => u.entry.id === b.id)).toBe(true);
    }
  });

  it("reports no-room instead of oversizing when every candidate group is full", () => {
    const entries = [kid(50), kid(51), kid(60), kid(61)];
    const bumper = kid(55, "10U", { bumpWeight: 1 });
    const { groups, unplaced } = groupWrestlers([...entries, bumper], USAW_KIDS_DIVISIONS, {
      targetSize: 2,
      minSize: 2,
      maxSize: 2,
    });
    expect(groups.map((g) => g.members.length)).toEqual([2, 2]);
    expect(unplaced).toHaveLength(1);
    expect(unplaced[0]!.entry.id).toBe(bumper.id);
    expect(unplaced[0]!.reason).toBe("no-room");
  });

  it("flags hand-edited groups that exceed maxSize", () => {
    const members = [40, 41, 42, 43, 44, 45].map((w) => kid(w));
    const g = evaluateGroup("10U-01", "10U", 1, members);
    expect(g.flags).toContainEqual({ type: "oversized", size: 6, maxSize: DEFAULT_GROUPING_OPTIONS.maxSize });
  });
});
