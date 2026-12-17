import type { Db } from "./db";

const MIN_DWELL_S = 15;

function csvField(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvField).join(",")).join("\n") + "\n";

type EventRow = {
  id: number;
  participant_id: number;
  ts_client: number | null;
  ts_server: number;
  type: string;
  payload_json: string | null;
};

export function buildExports(db: Db): { participantsCsv: string; eventsCsv: string } {
  const participants = db.prepare("SELECT * FROM participants ORDER BY id").all() as {
    id: number;
    prolific_pid: string;
    surface: string;
    modality: string;
    created_at: string;
    completed_at: string | null;
  }[];
  const events = db.prepare("SELECT * FROM events ORDER BY id").all() as EventRow[];
  const byParticipant = new Map<number, EventRow[]>();
  for (const e of events) {
    if (!byParticipant.has(e.participant_id)) byParticipant.set(e.participant_id, []);
    byParticipant.get(e.participant_id)!.push(e);
  }

  const pRows: unknown[][] = [
    [
      "participant_id",
      "prolific_pid",
      "surface",
      "modality",
      "created_at",
      "completed_at",
      "completed",
      "attention_check_passed",
      "min_dwell_flag",
      "units_seen",
    ],
  ];

  for (const p of participants) {
    const evs = byParticipant.get(p.id) ?? [];

    let attentionPassed = 0;
    for (const e of evs) {
      if (e.type !== "survey_submit" || !e.payload_json) continue;
      const payload = JSON.parse(e.payload_json) as { name?: string; answers?: Record<string, string> };
      if (payload.name === "post" && payload.answers?.attention_check === "2") attentionPassed = 1;
    }

    // min-dwell: any task where task_complete follows first unit_impression in < MIN_DWELL_S
    const impressions = new Map<string, number>();
    let minDwellFlag = 0;
    for (const e of evs) {
      const packId = e.payload_json ? (JSON.parse(e.payload_json) as { packId?: string }).packId : undefined;
      if (!packId || e.ts_client === null) continue;
      if (e.type === "unit_impression" && !impressions.has(packId)) impressions.set(packId, e.ts_client);
      if (e.type === "task_complete") {
        const seen = impressions.get(packId);
        if (seen !== undefined && e.ts_client - seen < MIN_DWELL_S * 1000) minDwellFlag = 1;
      }
    }

    pRows.push([
      p.id,
      p.prolific_pid,
      p.surface,
      p.modality,
      p.created_at,
      p.completed_at ?? "",
      p.completed_at ? 1 : 0,
      attentionPassed,
      minDwellFlag,
      impressions.size, // topics whose unit was at least half visible
    ]);
  }

  const eRows: unknown[][] = [
    ["event_id", "participant_id", "prolific_pid", "ts_client", "ts_server", "type", "payload_json"],
  ];
  const pidOf = new Map(participants.map((p) => [p.id, p.prolific_pid]));
  for (const e of events) {
    eRows.push([e.id, e.participant_id, pidOf.get(e.participant_id) ?? "", e.ts_client, e.ts_server, e.type, e.payload_json]);
  }

  return { participantsCsv: toCsv(pRows), eventsCsv: toCsv(eRows) };
}
