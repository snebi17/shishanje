"use client";

import { secondaryButton } from "@/components/ui";

type Props = {
  page: number;
  pages: number;
  onChange: (page: number) => void;
  previous: string;
  next: string;
};

export default function Pagination({ page, pages, onChange, previous, next }: Props) {
  if (pages <= 1) return null;

  return (
    <nav className="mt-4 flex items-center justify-between gap-2 text-[12px] text-[#5c6e65]" aria-label={`${previous} / ${next}`}>
      <button type="button" className={secondaryButton} disabled={page === 0} onClick={() => onChange(page - 1)}>
        {previous}
      </button>
      <span aria-live="polite">{page + 1} / {pages}</span>
      <button type="button" className={secondaryButton} disabled={page >= pages - 1} onClick={() => onChange(page + 1)}>
        {next}
      </button>
    </nav>
  );
}
