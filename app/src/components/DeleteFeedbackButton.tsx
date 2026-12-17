"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function DeleteFeedbackButton({ id, adminKey }: { id: number; adminKey: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!confirm(`Delete feedback note ${id}? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/feedback/${id}?key=${encodeURIComponent(adminKey)}`, { method: "DELETE" });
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
      title="Delete this note"
      aria-label={`Delete feedback ${id}`}
      data-testid="admin-delete-feedback"
      style={{ border: "none", background: "none", cursor: "pointer", fontSize: 14, padding: "0 4px" }}
    >
      🗑
    </button>
  );
}
