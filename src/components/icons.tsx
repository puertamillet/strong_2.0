/** Line icons on a 24px grid, drawn with currentColor so they follow the theme. */
const paths = {
  dashboard: (
    <>
      <rect x="3.75" y="12" width="4" height="8" rx="1.2" />
      <rect x="10" y="4" width="4" height="16" rx="1.2" />
      <rect x="16.25" y="8.5" width="4" height="11.5" rx="1.2" />
    </>
  ),
  train: (
    <>
      <rect x="5" y="6.5" width="3" height="11" rx="1.2" />
      <rect x="16" y="6.5" width="3" height="11" rx="1.2" />
      <rect x="2.25" y="9.25" width="2.75" height="5.5" rx="1" />
      <rect x="19" y="9.25" width="2.75" height="5.5" rx="1" />
      <path d="M8 12h8" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.49-6.01" />
      <path d="M6 2.8V6h3.2" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  exercises: (
    <>
      <path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20" />
      <path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" strokeWidth="2.8" />
    </>
  ),
  trophy: (
    <>
      <path d="M7.5 4h9v4.5a4.5 4.5 0 0 1-9 0V4Z" />
      <path d="M7.5 6H5.25a2 2 0 0 0 0 4h2.6M16.5 6h2.25a2 2 0 0 1 0 4h-2.6" />
      <path d="M12 13v3.5M8.5 20h7M10 16.5h4l.5 3.5h-5l.5-3.5Z" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  plateau: <path d="M3.5 18l5-6.5 3.5 3.5h8.5" />,
  camera: (
    <>
      <rect x="2.75" y="6.5" width="13" height="11" rx="2.2" />
      <path d="M15.75 10.75l5.5-3.25v9l-5.5-3.25" />
    </>
  ),
  chevronDown: <path d="M6 9.5l6 6 6-6" />,
  chevronUp: <path d="M6 14.5l6-6 6 6" />,
  chevronLeft: <path d="M14.5 6l-6 6 6 6" />,
  chevronRight: <path d="M9.5 6l6 6-6 6" />,
  timer: (
    <>
      <circle cx="12" cy="13.5" r="7" />
      <path d="M12 13.5V10M10 3h4M18.5 6.5l1.2-1.2" />
    </>
  ),
  settings: (
    <>
      <path d="M3.5 7h9.5M19 7h1.5M3.5 17h1.5M11 17h9.5" />
      <circle cx="16" cy="7" r="2.5" />
      <circle cx="8" cy="17" r="2.5" />
    </>
  ),
  cardio: (
    <>
      <path d="M12 20s-7.75-4.6-7.75-10.4A4.25 4.25 0 0 1 12 7.15a4.25 4.25 0 0 1 7.75 2.45C19.75 15.4 12 20 12 20Z" />
      <path d="M7 12.5h2.6l1.4-2.5 2 4 1.4-1.5H17" />
    </>
  ),
  repeat: (
    <>
      <path d="M4.5 11V9.5a3 3 0 0 1 3-3h11M16 4l2.5 2.5L16 9" />
      <path d="M19.5 13v1.5a3 3 0 0 1-3 3h-11M8 20l-2.5-2.5L8 15" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9.5h3.25L12 5.5v13l-4.75-4H4v-5Z" />
      <path d="M15.5 9.25a4 4 0 0 1 0 5.5M18.25 6.75a7.5 7.5 0 0 1 0 10.5" />
    </>
  ),
  soundOff: (
    <>
      <path d="M4 9.5h3.25L12 5.5v13l-4.75-4H4v-5Z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  /** Filled: the heart rate to go at. */
  heart: (
    <path
      d="M12 19.25s-7.25-4.3-7.25-9.65A3.95 3.95 0 0 1 12 7.35a3.95 3.95 0 0 1 7.25 2.25c0 5.35-7.25 9.65-7.25 9.65Z"
      fill="currentColor"
    />
  ),
}

export type IconName = keyof typeof paths

export function Icon({ name, size = 26 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}
