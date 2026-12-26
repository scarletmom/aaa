/** The logo: one line that is an i (with its dot), a p and a play button. Keep in step with app/icon.svg and static-src/assets/js/app.js. */
export default function BrandMark({ className = 'h-7 sm:h-8' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="17.5 0 67 100" className={`w-auto flex-none ${className}`}>
      <path
        d="M27 92V42C27 35 32 32 38 35L71 52C77 55 77 61 71 64L27 86"
        fill="none"
        stroke="currentColor"
        strokeWidth="15.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="27" cy="9.5" r="9.5" fill="#ffbe0b" />
    </svg>
  );
}
