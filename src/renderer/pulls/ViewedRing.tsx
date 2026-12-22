/** A ring filled by the share of a pull request's files you have viewed. */
export function ViewedRing({ seen, files }: { seen: number; files: number }) {
  return (
    <svg className="kd-pull-progress-ring" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <circle
        cx="8"
        cy="8"
        r="6.25"
        pathLength={100}
        strokeDasharray={`${files === 0 ? 0 : (seen / files) * 100} 100`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}
