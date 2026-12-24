export function ProcureXLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M2 4H77A41 41 0 0 1 77 86H71V115L50 88V65H31.5L9 40H30.5L2 4ZM50 25H74.5A20 20 0 0 1 74.5 65H50V25Z"
        fill="currentColor"
      />
    </svg>
  );
}
