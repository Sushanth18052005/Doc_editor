/** A text cursor on a swipe of highlighter. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M2 7.5 30 5v20.5L2 28z" fill="#FFE14D" />
      <path d="M12 6.5c2.2 0 4 1 4 3v13c0 2-1.800 3-4 3M20 6.500c-2.200 0-4 1-4 3v13c0 2 1.800 3 4 3" stroke="#14213D" strokeWidth="2.400" strokeLinecap="round" />
    </svg>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <BrandMark />
      Ajaia Docs
    </span>
  );
}
