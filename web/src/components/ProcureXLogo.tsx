export function ProcureXLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M5 4.5H13.5L19 10L13.5 15.5H9.5V19.5H5V4.5Z" fill="currentColor" />
      <path d="M14.5 19.5L19 15V19.5H14.5Z" fill="currentColor" fillOpacity="0.6" />
    </svg>
  );
}
