interface HomyxLogoProps {
  /** Use 'dark' on dark slate headers (e.g., Super Admin console) and 'light' on white surfaces */
  variant?: 'light' | 'dark';
  /** Pixel height/width of the emblem mark */
  size?: number;
  /** Whether to show the 'Homyx' wordmark next to the emblem */
  showWordmark?: boolean;
  className?: string;
  wordmarkClassName?: string;
}

export function HomyxLogo({
  variant = 'light',
  size = 28,
  showWordmark = true,
  className = '',
  wordmarkClassName = '',
}: HomyxLogoProps) {
  const badgeFill = variant === 'dark' ? '#10B981' : '#047857';
  const pillarStroke = '#FFFFFF';
  const bridgeStroke = variant === 'dark' ? '#ECFDF5' : '#A7F3D0';
  const defaultWordmark =
    variant === 'dark'
      ? 'text-lg font-bold tracking-tight text-white'
      : 'text-xl font-bold tracking-tight text-slate-900 dark:text-white';

  return (
    <span className={`inline-flex items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Friendly Rounded Squircle Badge */}
        <rect x="4" y="4" width="56" height="56" rx="24" fill={badgeFill} />
        {/* Gentle Welcoming Arch Crossbar (tucked behind pillars) */}
        <path
          d="M20.5 32C26.5 29.4 37.5 29.4 43.5 32"
          stroke={bridgeStroke}
          strokeWidth="6.2"
          strokeLinecap="round"
        />
        {/* Bowed Friendly Rounded H Pillars */}
        <path
          d="M23.2 19.5C18.6 26.8 18.6 37.2 23.2 44.5"
          stroke={pillarStroke}
          strokeWidth="6.8"
          strokeLinecap="round"
        />
        <path
          d="M40.8 19.5C45.4 26.8 45.4 37.2 40.8 44.5"
          stroke={pillarStroke}
          strokeWidth="6.8"
          strokeLinecap="round"
        />
      </svg>
      {showWordmark && (
        <span className={wordmarkClassName || defaultWordmark}>Homyx Warga</span>
      )}
    </span>
  );
}
