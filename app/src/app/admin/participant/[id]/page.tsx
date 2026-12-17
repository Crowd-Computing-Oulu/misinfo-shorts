import { getDb } from "@/lib/db";
import { isValidAdminKey, participantDetail } from "@/lib/admin";
import styles from "../../admin.module.css";

export const dynamic = "force-dynamic";

const mono = `${styles.cell} ${styles.mono}`;

const stamp = (ms: number | null) => (ms == null ? "" : new Date(ms).toISOString().replace("T", " ").slice(0, 19));

export default async function ParticipantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  // wrong or missing key: intentionally blank page, no hint that anything exists
  if (!isValidAdminKey(key)) return <div />;

  const id = Number((await params).id);
  const detail = Number.isInteger(id) ? participantDetail(getDb(), id) : null;
  const back = `/admin?key=${encodeURIComponent(key!)}`;
  if (!detail) {
    return (
      <main className={styles.page}>
        <div className={styles.inner}>
          <p>
            <a href={back}>← Study admin</a>
          </p>
          <p>No participant with id {String(id)}.</p>
        </div>
      </main>
    );
  }
  const { participant: p, surveys, events } = detail;

  return (
    <main className={styles.page}>
      <div className={styles.inner}>
        <p>
          <a href={back}>← Study admin</a>
        </p>
        <h1>Participant {p.id}</h1>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <tbody>
              {(
                [
                  ["prolific pid", p.prolific_pid],
                  ["study id", p.study_id ?? "—"],
                  ["session id", p.session_id ?? "—"],
                  ["condition", `${p.surface} × ${p.modality}`],
                  ["started", p.created_at],
                  ["completed", p.completed_at ?? "—"],
                  ["logged interactions", String(events.length)],
                ] as const
              ).map(([k, v]) => (
                <tr key={k}>
                  <th className={styles.cell} style={{ width: 180, fontWeight: 600 }}>
                    {k}
                  </th>
                  <td className={styles.cell}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2>Survey answers</h2>
        {surveys.length === 0 && <p className={styles.muted}>No surveys submitted yet.</p>}
        {surveys.map((s, i) => (
          <div key={`${s.name}-${i}`} data-testid={`survey-${s.name}`}>
            <h3 style={{ fontSize: 15, marginBottom: 6 }}>{s.name}</h3>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <tbody>
                  {Object.entries(s.answers).map(([field, answer]) => (
                    <tr key={field}>
                      <td className={mono} style={{ width: 320 }}>
                        {field}
                      </td>
                      <td className={styles.cell}>{answer}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}

        <h2>Logged interactions</h2>
        <div className={styles.scroll}>
          <table className={styles.table} data-testid="event-log">
            <thead>
              <tr>
                <th className={styles.cell}>#</th>
                <th className={styles.cell}>server time (UTC)</th>
                <th className={styles.cell}>client time</th>
                <th className={styles.cell}>type</th>
                <th className={styles.cell}>payload</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td className={styles.cell}>{e.id}</td>
                  <td className={styles.cell}>{stamp(e.ts_server)}</td>
                  <td className={styles.cell}>{stamp(e.ts_client)}</td>
                  <td className={styles.cell}>{e.type}</td>
                  <td className={mono}>{e.payload == null ? "" : JSON.stringify(e.payload)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
