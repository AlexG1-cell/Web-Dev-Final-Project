// BookRank is CC BY 4.0, so this sits next to every BookRank rank or score.
// The wording comes from the API's attribution field rather than being typed out here.
export default function BookRankAttribution({
  attribution,
  sourceUrl,
}: {
  attribution: { text: string; url: string };
  sourceUrl?: string;
}) {
  return (
    <p className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-xs text-ink-muted">
      <span>{attribution.text}</span>
      <a
        href={sourceUrl ?? attribution.url}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary underline"
      >
        View on BookRank ↗
      </a>
    </p>
  );
}
