import { useId } from 'react'

type Props = {
  className?: string
  title?: string
}

/** Tingg wordmark — icon + script name side by side. */
export function TinggMark({ className = 'h-8', title = 'Tingg' }: Props) {
  const gid = useId().replace(/:/g, '')

  return (
    <svg
      className={className}
      viewBox="0 0 220 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient
          id={`tingg-g-${gid}`}
          x1="8"
          y1="8"
          x2="56"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#14B8A6" />
        </linearGradient>
      </defs>

      <rect width="64" height="64" rx="16" fill={`url(#tingg-g-${gid})`} />
      <path
        d="M32 18c7.7 0 14 6.3 14 14"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M32 12c11 0 20 9 20 20"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="32" cy="40" r="8" fill="#fff" />

      <text
        x="78"
        y="43"
        fill="currentColor"
        fontFamily="'Fredoka', sans-serif"
        fontSize="40"
        fontWeight="600"
        letterSpacing="-0.5"
      >
        tingg
      </text>
    </svg>
  )
}
