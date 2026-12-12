// removable adds the ✕ used in the "Active filters" row, where clicking takes the filter off.
export default function FilterChip({
  label,
  isSelected,
  onSelect,
  removable = false,
}: {
  label: string;
  isSelected: boolean;
  onSelect: () => void;
  removable?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={removable ? undefined : isSelected}
      aria-label={removable ? `Remove filter: ${label}` : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium ${
        isSelected
          ? "border-transparent bg-primary text-white hover:bg-primary-hover"
          : "border-border-strong bg-surface text-ink hover:bg-surface-muted"
      }`}
    >
      {label}
      {removable && (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M10.5 3.5L3.5 10.5M3.5 3.5L10.5 10.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}
