// success is for a finished book, so a full bar reads as done rather than in progress.
export default function ProgressBar({
  value,
  tone = "primary",
}: {
  value: number;
  tone?: "primary" | "success";
}) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
      <div
        className={`h-full rounded-full ${tone === "success" ? "bg-success" : "bg-primary"}`}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}
