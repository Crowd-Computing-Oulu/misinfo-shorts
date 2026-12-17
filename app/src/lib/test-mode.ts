// Test mode: a researcher-only run through the flow that never touches the
// database. The session lives entirely in the ms_test cookie, which holds the
// condition and nothing else, so there is no participant row to filter out of
// the study data later. Entering it requires the admin key (see /api/test).
import { MODALITIES, SURFACES, type Condition } from "./conditions";
import { readCookie } from "./session";
import type { ParticipantRow } from "./assign";

export const TEST_COOKIE = "ms_test";

// Seeds the deterministic task order so every test run sees the same sequence.
// Never written to the database; real participant ids start at 1.
export const TEST_PARTICIPANT_ID = 0;

export function parseCondition(raw: string | null | undefined): Condition | null {
  if (!raw) return null;
  const [surface, modality] = raw.split(":");
  if (!SURFACES.includes(surface as never) || !MODALITIES.includes(modality as never)) return null;
  return { surface, modality } as Condition;
}

export function formatCondition(c: Condition): string {
  return `${c.surface}:${c.modality}`;
}

export function testConditionFromCookieHeader(header: string | null): Condition | null {
  return parseCondition(readCookie(header, TEST_COOKIE));
}

// A participant-shaped object for the flow pages to render against.
export function testParticipant(c: Condition): ParticipantRow {
  return {
    id: TEST_PARTICIPANT_ID,
    prolific_pid: "TEST",
    study_id: null,
    session_id: null,
    surface: c.surface,
    modality: c.modality,
    created_at: "",
    completed_at: null,
  };
}
