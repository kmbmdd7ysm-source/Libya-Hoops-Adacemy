const paths = {
  basketball: (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M3.25 12h17.5M12 3.25v17.5M5.7 5.9c5.3 2.5 5.3 9.7 0 12.2M18.3 5.9c-5.3 2.5-5.3 9.7 0 12.2" />
    </>
  ),
  share: (
    <path d="M12 15.5V3.5m-4 4 4-4 4 4M6 11v8a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 19v-8" />
  ),
  expand: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M4 4l5 5m11-5-5 5M4 20l5-5m11 5-5-5" />,
  eye: (
    <>
      <path d="M2.5 12s3.4-6.4 9.5-6.4 9.5 6.4 9.5 6.4-3.4 6.4-9.5 6.4S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  eyeOff: (
    <>
      <path d="m3.5 3.5 17 17M9.3 6c.9-.3 1.8-.4 2.7-.4 6.1 0 9.5 6.4 9.5 6.4s-.9 1.7-2.5 3.3M6.3 7.5A18 18 0 0 0 2.5 12s3.4 6.4 9.5 6.4c1.7 0 3.2-.5 4.6-1.2" />
    </>
  ),
  email: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  x: <path d="m4 4 12 16h4L8 4H4Zm15 0-6.5 7.5M4 20l6.4-7.3" />,
  whatsapp: (
    <>
      <path d="M20.6 11.6a8.5 8.5 0 0 1-12.7 7.5l-4.8 1.3 1.3-4.7a8.5 8.5 0 1 1 16.2-4.1Z" />
      <path d="M8.6 8.1c-.8 1.1-.3 2.8 1.6 4.7 1.7 1.7 3.4 2.4 4.7 1.8l.8-1.4-2-1-1 1c-1.2-.5-2.1-1.4-2.7-2.6l.7-.9-.9-1.9Z" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <ellipse cx="12" cy="12" rx="3.7" ry="8.5" />
      <path d="M3.5 12h17" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.7" />
      <path d="m15.4 15.4 4.8 4.8" />
    </>
  ),
  bag: (
    <>
      <path d="M5.4 8.4h13.2l1.1 11.1a1.2 1.2 0 0 1-1.2 1.3h-13a1.2 1.2 0 0 1-1.2-1.3z" />
      <path d="M8.7 9.2V6.7a3.3 3.3 0 0 1 6.6 0v2.5" />
    </>
  ),
  heart: (
    <path d="M12 20.4 4.6 13C.1 8.3 5.5 1.6 10.6 6.1L12 7.5l1.4-1.4C18.5 1.6 23.9 8.3 19.4 13Z" />
  ),
  compare: (
    <>
      <path d="M3 8h17l-4-4m5 12H4l4 4" />
    </>
  ),
  menu: (
    <>
      <path d="M3 5.5h18M3 12h18M3 18.5h18" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.4 9.2a2.8 2.8 0 1 1 4.1 2.5c-1 .6-1.5 1.1-1.5 2.2" />
      <path d="M12 17.2h.01" />
    </>
  ),
  chat: (
    <path d="M20.5 11a8.3 8.3 0 0 1-8.7 8.2 10 10 0 0 1-3.6-.7L3.4 20l1.3-4.5A8.2 8.2 0 0 1 3.5 11a8.5 8.5 0 0 1 17 0ZM8.5 10.8h7" />
  ),
  print: <path d="M6 9V3h12v6M6 17H3V9h18v8h-3m-12-3h12v7H6zM17 11.5h1" />,
  orders: (
    <>
      <path d="M5.5 3.5h13v17l-2.2-1.4-2.1 1.4-2.2-1.4-2.2 1.4-2.1-1.4-2.2 1.4zM9 8h6m-6 4h6m-6 4h3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="7.4" r="3.7" />
      <path d="M4.9 20.3c.4-4.1 3.2-6.5 7.1-6.5s6.7 2.4 7.1 6.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="m14.5 5-7 7 7 7" />,
  chevron: <path d="m8 10 4 4 4-4" />,
  check: <path d="m5 12.5 4.2 4.2L19 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  filter: (
    <>
      <path d="M3 7.5h4m5 0h9M3 16.5h10m5 0h3" />
      <circle cx="9.5" cy="7.5" r="2.5" />
      <circle cx="15.5" cy="16.5" r="2.5" />
    </>
  ),
  sort: (
    <>
      <path d="M5.5 4.5v15m-3-3 3 3 3-3M12 6h9m-9 5.5h6.5M12 17h4" />
    </>
  ),
  arrow: <path d="M5 12h14M14 7l5 5-5 5" />,
  play: <path d="m9 6 9 6-9 6V6Z" />,
  pause: <path d="M9 6v12M15 6v12" />,
  previous: <path d="m15 5-7 7 7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  copy: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v6" />
      <path d="M12 17h.01" />
    </>
  ),
  ruler: (
    <>
      <path d="M3 7h18v10H3Z" />
      <path d="M7 7v4m3-4v2m3-2v4m3-4v2" />
    </>
  ),
};

export default function Icon({ name, size = 24, strokeWidth = 1.8, className = '' }) {
  return (
    <svg
      className={className}
      data-icon={name}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name] || null}
    </svg>
  );
}
