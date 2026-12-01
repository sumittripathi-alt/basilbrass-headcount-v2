/** Ring chart (Ventixe "Ticket Sales" style), used for RSVP status. Pure SVG, no chart library. */
export type Slice = { label: string; value: number; color: string };

export default function Donut({ slices, center, sub }: { slices: Slice[]; center: string; sub: string }) {
  const total = slices.reduce((n, s) => n + s.value, 0);
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg viewBox="0 0 200 200" className="mx-auto h-48 w-48" role="img" aria-label={`${sub}: ${center}`}>
      <circle cx="100" cy="100" r={r} fill="none" stroke="var(--color-cream-deep)" strokeWidth="26" />
      {total > 0 &&
        slices
          .filter((s) => s.value > 0)
          .map((s) => {
            const len = (s.value / total) * c;
            const el = (
              <circle
                key={s.label}
                cx="100"
                cy="100"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth="26"
                strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 100 100)"
                className="draw"
              />
            );
            offset += len;
            return el;
          })}
      <text x="100" y="92" textAnchor="middle" fontSize="12" fill="var(--color-muted)">
        {sub}
      </text>
      <text x="100" y="120" textAnchor="middle" fontSize="28" fontWeight="600" fill="var(--color-basil)">
        {center}
      </text>
    </svg>
  );
}
