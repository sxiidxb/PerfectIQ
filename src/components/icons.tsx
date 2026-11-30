const paths: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V21h5v-6h4v6h5V9.5",
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  video: "M3 6.5A2.5 2.5 0 0 1 5.5 4h9A2.5 2.5 0 0 1 17 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 17.5zM17 10l4-2.5v9L17 14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4.2-4.2",
  seo: "M12 3 4.5 7v6c0 4.2 3.2 7.3 7.5 8 4.3-.7 7.5-3.8 7.5-8V7zM9 12l2 2 4-4.5",
  competitors: "M6 20V11M12 20V5M18 20v-6",
  trends: "M3 17l5.5-6 4 3.5L21 6M21 6h-5M21 6v5",
  ideas: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.4.8 1 .8 1.6V17h5.4v-1.5c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3z",
  refresh: "M20 11a8 8 0 1 0-2.6 6M20 5v6h-6",
  copy: "M9 9h10v12H9zM5 15V3h10",
  check: "M4 12.5 9 18 20 6",
  close: "M6 6l12 12M18 6 6 18",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  play: "M8 5.5v13l11-6.5z",
  users: "M16 19v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V19M9.5 9.5A3.5 3.5 0 1 0 9.5 2.5a3.5 3.5 0 0 0 0 7zM21 19v-1.5a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  eye: "M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2",
  spark: "M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1",
  bolt: "M13 2 4 14h6l-1 8 9-12h-6z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  dollar: "M12 2v20M17 6.5C17 4.6 14.8 3.5 12 3.5S7 4.7 7 6.8c0 4.4 10 2.6 10 7.2 0 2.1-2.2 3.3-5 3.3s-5-1.2-5-3",
  tag: "M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9zM7.5 7.5h.01",
  menu: "M4 7h16M4 12h16M4 17h16",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
  plus: "M12 5v14M5 12h14",
  image: "M3 5h18v14H3zM3 15.5l5-4.5 4 3.5 3-2.5 6 5M8.5 8.5h.01",
  download: "M12 4v11M7 10l5 5 5-5M4 20h16",
  upload: "M12 16V5M7 10l5-5 5 5M4 20h16",
  dna: "M7 3c0 5 10 5 10 10S7 18 7 21M17 3c0 5-10 5-10 10s10 5 10 8M8 7h8M8 12h8M8 17h8",
};

export function Icon({
  name,
  size = 18,
  className,
  filled,
}: {
  name: keyof typeof paths | string;
  size?: number;
  className?: string;
  filled?: boolean;
}) {
  const d = paths[name] ?? paths.info!;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
