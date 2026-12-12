import { READING_STATUSES, type ReadingStatus } from "@/types/book";

export const STATUS_LABELS = {
  "want-to-read": "Want to Read",
  "currently-reading": "Currently Reading",
  finished: "Finished",
};

const dots = {
  "want-to-read": "ring-2 ring-inset ring-ink-muted",
  "currently-reading": "bg-primary",
  finished: "bg-success",
};

export default function StatusSelect({
  status,
  onStatusChange,
  disabled = false,
}: {
  status: ReadingStatus;
  onStatusChange: (status: ReadingStatus) => void;
  disabled?: boolean;
}) {
  return (
    <div className="relative inline-flex items-center rounded-lg border border-border-strong bg-surface text-sm font-medium has-disabled:opacity-60">
      <span className={`pointer-events-none absolute left-3 size-2 rounded-full ${dots[status]}`} />
      <select
        value={status}
        onChange={(event) => onStatusChange(event.target.value as ReadingStatus)}
        disabled={disabled}
        aria-label="Reading status"
        className="appearance-none rounded-lg bg-transparent py-2 pr-9 pl-7 disabled:cursor-not-allowed"
      >
        {READING_STATUSES.map((value) => (
          <option key={value} value={value}>
            {STATUS_LABELS[value]}
          </option>
        ))}
      </select>
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        className="pointer-events-none absolute right-3 text-ink-muted"
        aria-hidden="true"
      >
        <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
