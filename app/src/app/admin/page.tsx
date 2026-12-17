import { getDb } from "@/lib/db";
import { isValidAdminKey, buildStats } from "@/lib/admin";
import { CELLS } from "@/lib/conditions";
import { listPackIds, loadPack } from "@/lib/pack";
import { formatCondition } from "@/lib/test-mode";
import { listFeedback } from "@/lib/feedback";
import DeleteParticipantButton from "@/components/DeleteParticipantButton";
import DeleteFeedbackButton from "@/components/DeleteFeedbackButton";
import styles from "./admin.module.css";

export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key } = await searchParams;
  // wrong or missing key: intentionally blank page, no hint that anything exists
  if (!isValidAdminKey(key)) return <div />;

  const db = getDb();
  const stats = buildStats(db);
  const packs = listPackIds().map((id) => loadPack(id));
  const feedback = listFeedback(db);
  const exportHref = (file: string) => `/api/admin/export?key=${encodeURIComponent(key!)}&file=${file}`;
  const assigned = stats.cells.map((c) => c.count);
  const spread = `${Math.min(...assigned)}–${Math.max(...assigned)}`;

  return (
    <main className={styles.page}>
      <div className={styles.inner}>
        <h1>Study admin</h1>
        <p>
          {stats.totalParticipants} participants ({stats.completed} completed) · {stats.eventsCount} logged interactions
          · <a href={exportHref("participants")}>participants.csv</a> · <a href={exportHref("events")}>events.csv</a>
        </p>

        <details className={styles.fold} data-testid="admin-cells">
          <summary>
            <h2>Cell balance (surface × modality)</h2>
            <span className={styles.hint}>
              {stats.cells.length} cells, assigned {spread} per cell
            </span>
          </summary>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.cell}>surface</th>
                  <th className={styles.cell}>modality</th>
                  <th className={styles.cell}>assigned</th>
                  <th className={styles.cell}>completed</th>
                </tr>
              </thead>
              <tbody>
                {stats.cells.map((c) => (
                  <tr key={`${c.surface}-${c.modality}`}>
                    <td className={styles.cell}>{c.surface}</td>
                    <td className={styles.cell}>{c.modality}</td>
                    <td className={styles.cell}>{c.count}</td>
                    <td className={styles.cell}>{c.completed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <h2>Test runs</h2>
        <p className={styles.hint} data-testid="admin-hint">
          Walk through a condition end to end with every questionnaire prefilled and a Skip button on each screen. Every
          run covers all five topics; the banner on the task screens links each one, so you can jump straight to a
          topic. Test runs write nothing to the database, so they never appear in the counts above or in the exports.
        </p>
        <div className={styles.chips}>
          {CELLS.map((c) => (
            <a
              key={formatCondition(c)}
              href={`/?test=true&key=${encodeURIComponent(key!)}&condition=${formatCondition(c)}`}
              target="_blank"
              rel="noopener"
              className={styles.chip}
            >
              {c.surface} × {c.modality}
            </a>
          ))}
        </div>

        <h2>Test feedback</h2>
        <p className={styles.hint} data-testid="admin-hint">
          Notes left with the Feedback button in the test banner. Each one is filed under the condition the tester was
          in and the screen they were on. These live in their own table, outside the counts and the exports.
        </p>
        {feedback.length === 0 ? (
          <p className={styles.hint} style={{ marginBottom: 32 }} data-testid="admin-feedback-empty">
            No notes yet.
          </p>
        ) : (
          <div className={styles.scroll}>
            <table className={styles.table} data-testid="admin-feedback">
              <thead>
                <tr>
                  <th className={styles.cell}>when (UTC)</th>
                  <th className={styles.cell}>condition</th>
                  <th className={styles.cell}>screen</th>
                  <th className={styles.cell}>note</th>
                  <th className={styles.cell}></th>
                </tr>
              </thead>
              <tbody>
                {feedback.map((f) => (
                  <tr key={f.id} data-testid="admin-feedback-row">
                    <td className={styles.cell} style={{ whiteSpace: "nowrap" }}>
                      {f.created_at}
                    </td>
                    <td className={styles.cell} style={{ whiteSpace: "nowrap" }}>
                      {f.surface}:{f.modality}
                    </td>
                    <td className={styles.cell}>
                      {f.topic ?? ""}
                      {f.topic && f.page ? " · " : ""}
                      <span className={styles.muted}>{f.page ?? ""}</span>
                    </td>
                    <td className={styles.cell} style={{ whiteSpace: "pre-wrap" }}>
                      {f.text}
                    </td>
                    <td className={styles.cell} style={{ whiteSpace: "nowrap" }}>
                      <DeleteFeedbackButton id={f.id} adminKey={key!} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h2>Content packs</h2>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.cell}>pack</th>
                <th className={styles.cell}>verdict</th>
                <th className={styles.cell}>fact-checker</th>
                <th className={styles.cell}>provenance</th>
                <th className={styles.cell}>video variants</th>
              </tr>
            </thead>
            <tbody>
              {packs.map((p) => (
                <tr key={p.id}>
                  <td className={styles.cell}>{p.id}</td>
                  <td className={styles.cell}>{p.claim.verdict}</td>
                  <td className={styles.cell}>
                    <a href={p.claim.factCheckUrl} target="_blank" rel="noreferrer">
                      {p.claim.factChecker}
                    </a>
                  </td>
                  <td className={styles.cell}>
                    {p.claim.source
                      ? `${p.claim.source.dataset === "google-factcheck-tools-api" ? "google api" : "claimreview-data"} ${p.claim.source.release} (${p.claim.source.label}${p.claim.source.ifcn ? ", IFCN" : ""})`
                      : "hand-authored — hydrate before launch"}
                  </td>
                  <td className={styles.cell}>
                    {[
                      p.renditions.video.variants?.heygen && "heygen",
                      p.renditions.video.variants?.replicate && "replicate",
                      p.renditions.video.variants?.cheap && "cheap",
                      "placeholder",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2>Recent participants</h2>
        <p className={styles.hint} data-testid="admin-hint">
          Logged interactions are every action a participant took (page views, video plays, survey submissions, and so
          on), one row each in the event log. View shows the survey answers and the full log; the bin deletes the
          participant and everything they logged, after a confirmation.
        </p>
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.cell}>id</th>
                <th className={styles.cell}>prolific pid</th>
                <th className={styles.cell}>condition</th>
                <th className={styles.cell}>started</th>
                <th className={styles.cell}>completed</th>
                <th className={styles.cell}>interactions</th>
                <th className={styles.cell}></th>
              </tr>
            </thead>
            <tbody>
              {stats.recent.map((r) => (
                <tr key={r.id}>
                  <td className={styles.cell}>{r.id}</td>
                  <td className={styles.cell}>{r.prolific_pid}</td>
                  <td className={styles.cell}>
                    {r.surface}:{r.modality}
                  </td>
                  <td className={styles.cell}>{r.created_at}</td>
                  <td className={styles.cell}>{r.completed_at ?? "—"}</td>
                  <td className={styles.cell}>{r.events}</td>
                  <td className={styles.cell} style={{ whiteSpace: "nowrap" }}>
                    <a href={`/admin/participant/${r.id}?key=${encodeURIComponent(key!)}`} data-testid="admin-view">
                      view
                    </a>{" "}
                    <DeleteParticipantButton id={r.id} pid={r.prolific_pid} events={r.events} adminKey={key!} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
