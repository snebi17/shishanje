"use client";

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
    <nav className="pagination" aria-label={`${previous} / ${next}`}>
      <button type="button" className="button button-light button-small" disabled={page === 0} onClick={() => onChange(page - 1)}>
        {previous}
      </button>
      <span aria-live="polite">{page + 1} / {pages}</span>
      <button type="button" className="button button-light button-small" disabled={page >= pages - 1} onClick={() => onChange(page + 1)}>
        {next}
      </button>
    </nav>
  );
}
