"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  title: string;
  backLabel: string;
  onClose: () => void;
  /** The surface's own look. */
  classes: { overlay: string; modal: string };
  children: ReactNode;
};

// The "disabled in this study" modal of the search and feed surfaces. Focus
// moves to its one button, stays there, and returns to whatever opened it. A
// plain div and not a native <dialog>, whose top layer would make the tester's
// Feedback panel unclickable while the modal is open.
export default function LockedDialog({ title, backLabel, onClose, classes, children }: Props) {
  const titleId = useId();
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    backRef.current?.focus({ preventScroll: true });
    // preventScroll, so closing never moves the page under the dwell logging
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  return (
    <div className={classes.overlay} onClick={onClose}>
      <div
        className={classes.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1} // a click on the text keeps focus inside, so Escape still works
        style={{ outline: "none" }}
        data-testid="locked-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Tab") {
            e.preventDefault();
            backRef.current?.focus();
          }
        }}
      >
        <strong id={titleId}>{title}</strong>
        {children}
        <button type="button" ref={backRef} onClick={onClose}>
          {backLabel}
        </button>
      </div>
    </div>
  );
}
