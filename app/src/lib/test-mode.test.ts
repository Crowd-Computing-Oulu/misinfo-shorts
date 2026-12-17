import { describe, it, expect } from "vitest";
import {
  TEST_COOKIE,
  TEST_PARTICIPANT_ID,
  formatCondition,
  parseCondition,
  testConditionFromCookieHeader,
  testParticipant,
} from "./test-mode";
import { readCookie, PID_COOKIE, participantIdFromCookieHeader } from "./session";
import { defaultAnswer, prefilledAnswers, type FieldDef } from "./measures";
import { loadSurvey } from "./study";
import { orderForParticipant } from "./flow";

describe("parseCondition", () => {
  it("accepts every valid surface:modality pair", () => {
    expect(parseCondition("serp:video")).toEqual({ surface: "serp", modality: "video" });
    expect(parseCondition("chat:infographic")).toEqual({ surface: "chat", modality: "infographic" });
    expect(parseCondition("feed:text")).toEqual({ surface: "feed", modality: "text" });
  });
  it("rejects unknown, malformed and empty values", () => {
    expect(parseCondition("serp:hologram")).toBeNull();
    expect(parseCondition("google:video")).toBeNull();
    expect(parseCondition("serp")).toBeNull();
    expect(parseCondition("")).toBeNull();
    expect(parseCondition(null)).toBeNull();
    expect(parseCondition(undefined)).toBeNull();
  });
  it("round-trips through formatCondition", () => {
    const c = { surface: "chat", modality: "text" } as const;
    expect(parseCondition(formatCondition(c))).toEqual(c);
  });
});

describe("cookie reading", () => {
  it("finds a percent-encoded condition among other cookies", () => {
    const header = `other=1; ${TEST_COOKIE}=serp%3Avideo; ${PID_COOKIE}=7`;
    expect(readCookie(header, TEST_COOKIE)).toBe("serp:video");
    expect(testConditionFromCookieHeader(header)).toEqual({ surface: "serp", modality: "video" });
  });
  it("reads an unencoded value too", () => {
    expect(testConditionFromCookieHeader(`${TEST_COOKIE}=chat:carousel`)).toEqual({
      surface: "chat",
      modality: "carousel",
    });
  });
  it("returns null without the cookie, and still reads participant ids", () => {
    expect(testConditionFromCookieHeader(`${PID_COOKIE}=7`)).toBeNull();
    expect(testConditionFromCookieHeader(null)).toBeNull();
    expect(participantIdFromCookieHeader(`${PID_COOKIE}=7`)).toBe(7);
  });
  it("ignores a garbage condition in the cookie", () => {
    expect(testConditionFromCookieHeader(`${TEST_COOKIE}=nonsense`)).toBeNull();
  });
});

describe("testParticipant", () => {
  it("carries the condition and an id no real participant can have", () => {
    const p = testParticipant({ surface: "chat", modality: "text" });
    expect(p.surface).toBe("chat");
    expect(p.modality).toBe("text");
    expect(p.id).toBe(TEST_PARTICIPANT_ID);
    // real ids come from SQLite AUTOINCREMENT and start at 1
    expect(p.id).toBeLessThan(1);
  });
  it("yields a stable task order so runs are reproducible", () => {
    expect(orderForParticipant(TEST_PARTICIPANT_ID)).toEqual(orderForParticipant(TEST_PARTICIPANT_ID));
    expect(orderForParticipant(TEST_PARTICIPANT_ID)).toHaveLength(5);
  });
});

const attentionCheck = loadSurvey().post.find((f) => f.id === "attention_check") as FieldDef;

describe("prefilled answers", () => {
  it("picks a usable default per field type", () => {
    expect(defaultAnswer({ id: "a", label: "", type: "likert7" })).toBe("4");
    expect(defaultAnswer({ id: "b", label: "", type: "radio", options: ["x", "y"] })).toBe("x");
    expect(defaultAnswer({ id: "c", label: "", type: "number" })).toBe("3");
    expect(defaultAnswer({ id: "d", label: "", type: "textarea" })).not.toBe("");
  });
  it("passes the attention check instead of using the likert default", () => {
    expect(defaultAnswer(attentionCheck)).toBe("2");
  });
  it("fills every required field, so the form submits without edits", () => {
    const fields: FieldDef[] = [
      { id: "age", label: "", type: "radio", options: ["18-24", "25-34"], required: true },
      { id: "scale_1", label: "", type: "likert7", required: true },
      { id: "reflection", label: "", type: "textarea", required: true },
      attentionCheck,
    ];
    const answers = prefilledAnswers(fields);
    expect(fields.filter((f) => f.required && !answers[f.id])).toEqual([]);
    expect(answers.age).toBe("18-24");
  });
});
