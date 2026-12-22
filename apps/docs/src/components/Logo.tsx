/** Steps to a T-junction, where most people go right. Also in public/favicon.svg and icon-sources/. */
const STEPS =
  "M25.6 54.8A2.7 2.7 0 0 1 31 54.8L31 58.4A2.7 2.7 0 0 1 25.6 58.4ZM33 47.4A2.7 2.7 0 0 1 38.4 47.4L38.4 51A2.7 2.7 0 0 1 33 51ZM25.6 40A2.7 2.7 0 0 1 31 40L31 43.6A2.7 2.7 0 0 1 25.6 43.6ZM33 32.6A2.7 2.7 0 0 1 38.4 32.6L38.4 36.2A2.7 2.7 0 0 1 33 36.2ZM25.6 25.2A2.7 2.7 0 0 1 31 25.2L31 28.8A2.7 2.7 0 0 1 25.6 28.8ZM33 17.8A2.7 2.7 0 0 1 38.4 17.8L38.4 21.4A2.7 2.7 0 0 1 33 21.4ZM27.56 10.75A2.7 2.7 0 0 1 32.55 12.81L31.17 16.14A2.7 2.7 0 0 1 26.18 14.07ZM37.57 2.68A2.7 2.7 0 0 1 39.64 7.67L36.31 9.05A2.7 2.7 0 0 1 34.25 4.06ZM44.9 9.5A2.7 2.7 0 0 1 44.9 14.9L41.3 14.9A2.7 2.7 0 0 1 41.3 9.5ZM52.3 2.1A2.7 2.7 0 0 1 52.3 7.5L48.7 7.5A2.7 2.7 0 0 1 48.7 2.1ZM59.7 9.5A2.7 2.7 0 0 1 59.7 14.9L56.1 14.9A2.7 2.7 0 0 1 56.1 9.5ZM22.3 2.69A2.11 2.11 0 0 1 22.3 6.91L19.5 6.91A2.11 2.11 0 0 1 19.5 2.69ZM14.62 10.53A1.67 1.67 0 0 1 14.62 13.87L12.38 13.87A1.67 1.67 0 0 1 12.38 10.53ZM6.93 3.56A1.24 1.24 0 0 1 6.93 6.04L5.27 6.04A1.24 1.24 0 0 1 5.27 3.56Z";

/** The logo of Trita.js, in the color of the text. Hidden from screen readers: the name is always next to it. */
export default function Logo({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="currentColor" aria-hidden="true" className={className}>
      <path d={STEPS} />
    </svg>
  );
}
