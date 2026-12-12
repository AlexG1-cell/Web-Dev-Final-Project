// Whatever sits on the right (a "View all" link, a This week / Today toggle) goes in as children.
export default function SectionHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-8">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-3xl font-semibold tracking-tight">{title}</h2>
        {subtitle && <p className="text-base text-ink-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}
