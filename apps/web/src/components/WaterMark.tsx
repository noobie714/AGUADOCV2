/** Large animated gallon / droplet visual for hero atmosphere */
export function WaterMark({ className = '' }: { className?: string }) {
  return (
    <div className={`relative ${className}`} aria-hidden>
      {/* Soft ripples */}
      <div className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20 ripple-ring" />
      <div
        className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/15 ripple-ring"
        style={{ animationDelay: '0.8s' }}
      />
      <div
        className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10 ripple-ring"
        style={{ animationDelay: '1.6s' }}
      />

      <svg
        className="animate-float relative z-[1] h-full w-full drop-shadow-[0_30px_60px_rgba(0,0,0,0.35)]"
        viewBox="0 0 280 340"
        fill="none"
      >
        <defs>
          <linearGradient id="jugBody" x1="60" y1="40" x2="220" y2="320" gradientUnits="userSpaceOnUse">
            <stop stopColor="#E8FBFF" stopOpacity="0.95" />
            <stop offset="0.45" stopColor="#7DD3FC" stopOpacity="0.55" />
            <stop offset="1" stopColor="#0E7575" stopOpacity="0.75" />
          </linearGradient>
          <linearGradient id="waterFill" x1="80" y1="120" x2="200" y2="300" gradientUnits="userSpaceOnUse">
            <stop stopColor="#38BDF8" />
            <stop offset="1" stopColor="#0E7575" />
          </linearGradient>
          <clipPath id="jugClip">
            <path d="M98 78c0-10 8-18 18-18h48c10 0 18 8 18 18v18h14c8 0 14 6 14 14v168c0 22-18 40-40 40H110c-22 0-40-18-40-40V110c0-8 6-14 14-14h14V78z" />
          </clipPath>
        </defs>

        {/* Cap */}
        <rect x="108" y="36" width="64" height="22" rx="8" fill="white" fillOpacity="0.9" />
        <rect x="118" y="28" width="44" height="12" rx="6" fill="white" fillOpacity="0.75" />

        {/* Jug body */}
        <path
          d="M98 78c0-10 8-18 18-18h48c10 0 18 8 18 18v18h14c8 0 14 6 14 14v168c0 22-18 40-40 40H110c-22 0-40-18-40-40V110c0-8 6-14 14-14h14V78z"
          fill="url(#jugBody)"
          stroke="white"
          strokeOpacity="0.55"
          strokeWidth="3"
        />

        {/* Water level */}
        <g clipPath="url(#jugClip)">
          <path
            className="animate-wave"
            d="M40 190 C90 170 130 210 180 185 C220 165 250 190 280 175 L280 340 L40 340 Z"
            fill="url(#waterFill)"
            fillOpacity="0.85"
          />
          <path
            className="animate-wave-slow"
            d="M40 205 C100 185 140 225 190 200 C230 180 255 205 280 195 L280 340 L40 340 Z"
            fill="#E0F7FA"
            fillOpacity="0.25"
          />
        </g>

        {/* Shine */}
        <path
          d="M118 100c0 0 6 70 4 140"
          stroke="white"
          strokeOpacity="0.45"
          strokeWidth="6"
          strokeLinecap="round"
        />

        {/* Droplet accent */}
        <g className="animate-float-delayed" transform="translate(200 70)">
          <path
            d="M24 8 C24 8 4 32 4 44a20 20 0 0040 0C44 32 24 8 24 8z"
            fill="#7DD3FC"
            fillOpacity="0.9"
          />
          <path
            d="M18 42c4 6 12 8 18 4"
            stroke="#0E7575"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.5"
          />
        </g>
      </svg>
    </div>
  );
}
