import { describe, it, expect } from "vitest";
import { TASK_TOPICS, orderForParticipant, orderForTestRun } from "./flow";

describe("orderForParticipant", () => {
  it("returns a permutation of all task topics", () => {
    const order = orderForParticipant(7);
    expect([...order].sort()).toEqual([...TASK_TOPICS].sort());
  });

  it("is deterministic for the same participant", () => {
    expect(orderForParticipant(42)).toEqual(orderForParticipant(42));
  });

  it("varies across participants", () => {
    const distinct = new Set(Array.from({ length: 50 }, (_, i) => orderForParticipant(i).join(",")));
    expect(distinct.size).toBeGreaterThan(5);
  });
});

describe("orderForTestRun", () => {
  it("puts topics with rendered video first and keeps the rest", () => {
    const order = orderForTestRun((t) => t === TASK_TOPICS[4] || t === TASK_TOPICS[1]);
    expect(order.slice(0, 2)).toEqual([TASK_TOPICS[1], TASK_TOPICS[4]]);
    expect([...order].sort()).toEqual([...TASK_TOPICS].sort());
  });

  it("falls back to the canonical order when nothing is rendered", () => {
    expect(orderForTestRun(() => false)).toEqual([...TASK_TOPICS]);
  });
});
