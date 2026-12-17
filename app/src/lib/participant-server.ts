import { cookies } from "next/headers";
import { getDb } from "./db";
import { PID_COOKIE } from "./session";
import { TEST_COOKIE, parseCondition, testParticipant } from "./test-mode";
import type { ParticipantRow } from "./assign";

export type CurrentParticipant = ParticipantRow & { isTest: boolean };

// Server-component helper: resolve the current participant from the session
// cookie. A test-mode cookie wins and yields a synthetic, unsaved participant.
export async function currentParticipant(): Promise<CurrentParticipant | null> {
  const jar = await cookies();

  const testCondition = parseCondition(jar.get(TEST_COOKIE)?.value);
  if (testCondition) return { ...testParticipant(testCondition), isTest: true };

  const raw = jar.get(PID_COOKIE)?.value;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = getDb().prepare("SELECT * FROM participants WHERE id = ?").get(id) as ParticipantRow | undefined;
  return row ? { ...row, isTest: false } : null;
}
