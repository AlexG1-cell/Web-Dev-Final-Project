import FilterChip from "./filter-chip";

// The only categories /api/trending accepts for a ranking, with the names it shows for them.
export const CATEGORIES = [
  { category: "fantasy", display: "Fantasy" },
  { category: "science-fiction", display: "Science Fiction" },
  { category: "crime", display: "Crime" },
  { category: "literary-fiction", display: "Literary Fiction" },
  { category: "young-adult", display: "Young Adult" },
  { category: "business", display: "Business" },
];

export default function CategoryChips({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (category: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {CATEGORIES.map((entry) => (
        <FilterChip
          key={entry.category}
          label={entry.display}
          isSelected={entry.category === selected}
          onSelect={() => onSelect(entry.category)}
        />
      ))}
    </div>
  );
}
