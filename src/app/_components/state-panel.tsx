// One panel for every "nothing to show here" case: empty, signed out, server problem, no results.
// The page decides the wording and passes its buttons or links in as children.
export default function StatePanel({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex max-w-xl flex-col gap-3 rounded-2xl border border-border bg-surface p-6 shadow-sm">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-sm text-ink-muted">{message}</p>
      {children && <div className="flex flex-wrap gap-3 pt-1">{children}</div>}
    </div>
  );
}
