const PATHS = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  cross: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  alert: "M12 7.5v5.5M12 16.5v.01M12 3a9 9 0 100 18 9 9 0 000-18z",
  arrow: "M5 12h14M13 6l6 6-6 6",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
};

/** Decoration only: the words next to it always say the same. */
export function Icon({ name, className = "size-4" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Four answer bubbles, one filled in. */
export function Logo() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true" className="size-7 shrink-0">
      <g fill="none" strokeWidth={2} className="stroke-[#d9486e]">
        <circle cx="8" cy="8" r="4.6" />
        <circle cx="20" cy="8" r="4.6" />
        <circle cx="8" cy="20" r="4.6" />
      </g>
      <circle cx="20" cy="20" r="5.6" className="fill-brand" />
    </svg>
  );
}
