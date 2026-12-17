"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DeleteParticipantButton({
  id,
  pid,
  events,
  adminKey,
}: {
  id: number;
  pid: string;
  events: number;
  adminKey: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!confirm(`Delete participant ${id} (${pid}) and their ${events} logged interactions? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/participant/${id}?key=${encodeURIComponent(adminKey)}`, { method: "DELETE" });
      if (!res.ok) alert(`Delete failed (${res.status})`);
    } finally {
      setBusy(false);
      router.refresh();
    }
  };

  return (
    <button
      type="button"
      onClick={remove}
      disabled={busy}
      title="Delete this participant and all their data"
      aria-label={`Delete participant ${id}`}
      data-testid="admin-delete"
      style={{ border: "none", background: "none", cursor: "pointer", fontSize: 14, padding: "0 4px" }}
    >
      🗑
    </button>
  );
}
