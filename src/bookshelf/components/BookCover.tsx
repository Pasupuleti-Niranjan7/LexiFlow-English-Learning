// Shows a book's stored cover, or a tinted placeholder with the title's first letter. Object URLs
// are revoked when the cover changes or the component unmounts, so memory does not accumulate.

import { useEffect, useState } from 'react';
import { getBookshelfRepository } from '../useBookshelf';
import type { BookRecord } from '../types';

export function BookCover({ book, className = '' }: { book: Pick<BookRecord, 'id' | 'title' | 'hasCover' | 'format'>; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!book.hasCover) {
      setSrc(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    getBookshelfRepository()
      .then(repo => repo.getCover(book.id))
      .then(cover => {
        if (!cover || !active) return;
        objectUrl = URL.createObjectURL(new Blob([cover.data], { type: cover.mediaType }));
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setSrc(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [book.id, book.hasCover]);

  if (src) {
    return <img className={`bs-cover ${className}`} src={src} alt="" loading="lazy" decoding="async" />;
  }
  const initial = book.title.trim().charAt(0).toUpperCase() || '?';
  return (
    <div className={`bs-cover bs-cover-placeholder ${className}`} aria-hidden="true">
      <span>{initial}</span>
      <small>{book.format.toUpperCase()}</small>
    </div>
  );
}
