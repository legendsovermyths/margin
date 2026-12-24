// Line icons in one style: 16px, 1.5 stroke, current colour (lucide-style geometry).
const P = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const IconFirst = () => (
  <svg {...P} aria-hidden>
    <path d="M17 18l-6-6 6-6M7 6v12" />
  </svg>
);
export const IconPrev = () => (
  <svg {...P} aria-hidden>
    <path d="M15 18l-6-6 6-6" />
  </svg>
);
export const IconNext = () => (
  <svg {...P} aria-hidden>
    <path d="M9 18l6-6-6-6" />
  </svg>
);
export const IconLast = () => (
  <svg {...P} aria-hidden>
    <path d="M7 18l6-6-6-6M17 6v12" />
  </svg>
);
export const IconFlip = () => (
  <svg {...P} aria-hidden>
    <path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
  </svg>
);
export const IconTrash = () => (
  <svg {...P} aria-hidden>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);
export const IconBookmark = ({ filled }: { filled?: boolean }) => (
  <svg {...P} fill={filled ? 'currentColor' : 'none'} aria-hidden>
    <path d="M7 4h10v16l-5-4-5 4z" />
  </svg>
);
export const IconUndo = () => (
  <svg {...P} aria-hidden>
    <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
);
export const IconRedo = () => (
  <svg {...P} aria-hidden>
    <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
  </svg>
);
export const IconPlus = () => (
  <svg {...P} aria-hidden>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconClose = () => (
  <svg {...P} aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
