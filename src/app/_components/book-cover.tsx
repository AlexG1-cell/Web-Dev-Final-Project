import Image from "next/image";
import type { Book } from "@/types/book";

// Widths from the design: ranked row, library row, recommendation card, book card,
// the middle cover of the Home hero, and the details page.
const sizes = {
  xs: { width: "w-10", pixels: "40px", showText: false },
  sm: { width: "w-16", pixels: "64px", showText: false },
  md: { width: "w-24", pixels: "96px", showText: true },
  lg: { width: "w-45", pixels: "180px", showText: true },
  hero: { width: "w-56", pixels: "224px", showText: true },
  xl: { width: "w-75", pixels: "300px", showText: true },
};

const placeholderColours = [
  "from-[#295445] to-[#173329]",
  "from-[#6B3A6E] to-[#3E1F41]",
  "from-[#E0B23B] to-[#B5861A]",
];

export default function BookCover({
  book,
  size = "lg",
}: {
  book: Book;
  size?: "xs" | "sm" | "md" | "lg" | "hero" | "xl";
}) {
  const { width, pixels, showText } = sizes[size];
  // The large cover only matters on the details page; everywhere else the thumbnail is plenty.
  const src = size === "xl" ? (book.coverUrlLarge ?? book.coverUrl) : book.coverUrl;
  // Many books have no cover, so give each a placeholder colour that stays the same between visits.
  const colour = placeholderColours[book.title.length % placeholderColours.length];

  return (
    <div
      className={`relative aspect-[2/3] shrink-0 overflow-hidden rounded-l-xs rounded-r-md shadow-md ${width}`}
    >
      {src ? (
        <Image src={src} alt={`Cover of ${book.title}`} fill sizes={pixels} className="object-cover" />
      ) : (
        <div
          className={`flex size-full flex-col justify-between bg-linear-[106deg] to-77% px-3 py-4 text-white ${colour}`}
        >
          <div className="h-0.5 w-6 bg-white/60" />
          {showText && (
            <p className="line-clamp-4 font-serif text-sm font-semibold">{book.title}</p>
          )}
          {showText && (
            <p className="line-clamp-2 text-xs font-semibold tracking-wider uppercase opacity-80">
              {book.authors[0]}
            </p>
          )}
        </div>
      )}
      <div className="absolute inset-y-0 left-0 w-1 bg-black/20" />
    </div>
  );
}
