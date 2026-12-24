interface BrandMarkProps {
  size?: number
  className?: string
  title?: string
}

/**
 * The SheetPocket mark: one jade tile, one white sheet folding into a pocket.
 * Deliberately drawn with closed paths so the same artwork also becomes the app icon.
 */
export function BrandMark({ size = 32, className, title }: BrandMarkProps): React.JSX.Element {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width="64" height="64" rx="16" fill="#0D8C60" />
      <path d="M20 11.5h16.2L45 20.8V38H20z" fill="#FFFFFF" />
      <path d="M36.2 11.5v7.1a2.4 2.4 0 0 0 2.4 2.4H45" fill="#BEE8D2" />
      <path
        d="M25 25.4h11M25 31h7"
        stroke="#0D8C60"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M15.5 34h33l-4.8 13.4a5 5 0 0 1-4.7 3.1H25a5 5 0 0 1-4.7-3.1z"
        fill="#FFFFFF"
      />
      <path
        d="M15.5 34h33"
        stroke="#0D8C60"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity=".28"
      />
      <path
        d="M29.5 42.3h8.5"
        stroke="#0D8C60"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  )
}
