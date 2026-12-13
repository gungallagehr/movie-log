type LogoProps = {
  size?: number
}

function Logo({ size = 56 }: LogoProps) {
  const holes = [
    [32, 21],
    [41.526, 26.5],
    [41.526, 37.5],
    [32, 43],
    [22.474, 37.5],
    [22.474, 26.5],
  ]

  return (
    <svg
      className="movie-logo"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="32" cy="32" r="29" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="25.5" stroke="currentColor" strokeWidth="1" />

      <g className="logo-reel">
        <circle cx="32" cy="32" r="15" stroke="currentColor" strokeWidth="1.5" />
        {holes.map(([cx, cy], index) => (
          <circle
            key={index}
            cx={cx}
            cy={cy}
            r="3.2"
            fill="currentColor"
            fillOpacity="0.9"
          />
        ))}
      </g>

      <path
        className="logo-star"
        d="M32 24.8l2.15 4.35 4.8.7-3.47 3.38.82 4.77L32 35.74l-4.3 2.26.82-4.77-3.47-3.38 4.8-.7L32 24.8z"
        fill="currentColor"
      />
    </svg>
  )
}

export default Logo
