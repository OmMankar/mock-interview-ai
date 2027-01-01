export function ScoreRing({ value, color, radius }) {
  const length = 2 * Math.PI * radius;
  return (
    <div className="relative w-fit">
      <svg width="180" height="180" className="score-ring" aria-hidden="true">
        <circle cx="90" cy="90" r={radius} stroke="#e5e7eb" strokeWidth="14" fill="none" />
        <circle cx="90" cy="90" r={radius} stroke={color} strokeWidth="14" fill="none"
          strokeDasharray={length} strokeDashoffset={length * (1 - value / 100)} strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <strong className="text-4xl">{Math.round(value)}%</strong>
        <span className="text-sm text-slate-600">Overall score</span>
      </div>
    </div>
  );
}
