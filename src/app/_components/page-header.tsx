// The band at the top of Search, Recommendations, Library and Dashboard.
// Any buttons go in as children and sit on the right.
export default function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex items-end justify-between gap-8 border-b border-border bg-surface-muted px-16 py-12">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-4xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-base text-ink-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex shrink-0 gap-3">{children}</div>}
    </header>
  );
}
