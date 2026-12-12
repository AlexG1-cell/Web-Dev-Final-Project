// A tag that is only read, never clicked. Clickable filters use FilterChip instead.
// "quiet" is for a BookRank rank resting on few ratings (confidence below 0.8).
const toneClasses = {
  neutral: "bg-surface-muted text-ink-muted",
  primary: "bg-primary-soft text-primary",
  accent: "bg-accent-soft text-accent",
  info: "bg-info-soft text-info",
  quiet: "border border-border text-ink-muted",
};

export default function Chip({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "primary" | "accent" | "info" | "quiet";
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold tracking-wider whitespace-nowrap ${toneClasses[tone]}`}
    >
      {label}
    </span>
  );
}
