import type { SVGProps } from "react";

/** This fork's mark, the king from its app icon, wherever upstream shows its wordmark. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M11 1h2v2h2v2h-2v2h4.2a2 2 0 0 1 1.92 2.56L16.9 17.25H7.1L4.88 9.56A2 2 0 0 1 6.8 7H11V5H9V3h2V1ZM6.5 18.5h11V20h-11v-1.5ZM5 21.25h14V23H5v-1.75Z"
        fill="currentColor"
      />
    </svg>
  );
}
