// The Parity mark. Placeholder from design A until the owner's logo arrives: replace this one component (and
// brand/mark.svg for the icons, then `npm run brand`) and every page, icon and card follows.
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg viewBox="0 0 26 26" width={size} height={size} aria-hidden="true">
      <rect x="2" y="7" width="22" height="3.2" rx="1.6" fill="currentColor" />
      <rect x="2" y="15.8" width="22" height="3.2" rx="1.6" fill="#F2A93B" />
    </svg>
  );
}
