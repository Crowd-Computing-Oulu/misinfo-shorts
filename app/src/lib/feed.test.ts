import { describe, it, expect } from "vitest";
import { avatarColor, formatCount, initials, itemPayload, rankedItems, unitRank } from "./feed";
import type { FeedItem, Pack } from "./pack";

const post = (id: string): FeedItem => ({
  id,
  kind: "post",
  author: "sunday.bakes",
  name: "Sunday Bakes",
  image: `feed/${id}.jpg`,
  width: 1080,
  height: 1350,
  caption: "c",
  likes: 1243,
  comments: 87,
  age: "2h",
  stance: "filler",
});
const packWith = (feed: FeedItem[]) => ({ id: "t", feed }) as unknown as Pack;

describe("rankedItems and itemPayload", () => {
  it("ranks 1-based in array order with the unit counted", () => {
    const feed = [post("p1"), post("p2"), { id: "unit", kind: "unit" } as FeedItem, post("p3")];
    const ranked = rankedItems(packWith(feed));
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(ranked[2].item.kind).toBe("unit");
    expect(unitRank(packWith(feed))).toBe(3);
    expect(unitRank(packWith([post("p1")]))).toBeNull();
  });
  it("builds the id, rank, stance payload, with stance unit for the unit", () => {
    expect(itemPayload(post("p2"), 7)).toEqual({ id: "p2", rank: 7, stance: "filler" });
    expect(itemPayload({ id: "unit", kind: "unit" }, 6)).toEqual({ id: "unit", rank: 6, stance: "unit" });
  });
});

describe("display helpers", () => {
  it("takes initials from the first two words and skips punctuation", () => {
    expect(initials("Sunday Bakes")).toBe("SB");
    expect(initials("Leo")).toBe("L");
    expect(initials("Mia · Holistic Living")).toBe("MH");
    expect(initials("")).toBe("?");
  });
  it("gives a stable hsl colour per handle", () => {
    expect(avatarColor("sunday.bakes")).toBe(avatarColor("sunday.bakes"));
    expect(avatarColor("sunday.bakes")).toMatch(/^hsl\(\d+ 55% 45%\)$/);
    expect(avatarColor("sunday.bakes")).not.toBe(avatarColor("trailnotes"));
  });
  it("formats counts with thousands separators", () => {
    expect(formatCount(87)).toBe("87");
    expect(formatCount(1243)).toBe("1,243");
    expect(formatCount(12400)).toBe("12,400");
  });
});
