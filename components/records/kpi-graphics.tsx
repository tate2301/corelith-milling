"use client";

/**
 * The small drawings under a record's figures. Each says one thing about the
 * figure above it at a glance, and none of them is a chart: there is no axis
 * and nothing to read off it.
 */

/** How likely, as a line that steps up at the likelihood. */
export function KpiStep({ percent }: { percent: number | null }) {
  const p = Math.max(0, Math.min(100, percent ?? 0));
  const x = Math.max(4, Math.min(96, p));
  const y = 22 - (p / 100) * 20;
  return (
    <svg className="rec-sg" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      <path className="a" d={`M${x} ${y} H100 V24 H${x} Z`} />
      <path className="l" d={`M0 22 H${x} V${y} H100`} />
    </svg>
  );
}

/** Where a quote has got to: raised, opened, answered. */
export function KpiTrack({ reached }: { reached: boolean[] }) {
  return (
    <div className="rec-sg rec-trk" aria-hidden="true">
      {reached.map((on, index) => (
        <span key={index} className="contents">
          {index > 0 ? <b /> : null}
          <i data-on={on || undefined} />
        </span>
      ))}
    </div>
  );
}

/** How much of what was invoiced has come in. */
export function KpiBar({ share }: { share: number }) {
  return (
    <div className="rec-sg rec-mbar" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, share))}%` }} />
    </div>
  );
}

/** How much is open, as a row of marks with that many raised. */
export function KpiBars({ count, of = 14 }: { count: number; of?: number }) {
  const on = Math.min(count, of);
  return (
    <div className="rec-sg rec-vbars" aria-hidden="true">
      {Array.from({ length: of }, (_, index) => (
        <i key={index} data-on={index >= of - on || undefined} />
      ))}
    </div>
  );
}
