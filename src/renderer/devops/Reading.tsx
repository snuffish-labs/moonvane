/** The rows' places while the first read is on its way; nothing moves. */
export function Reading({ what, from = "Azure DevOps" }: { what: string; from?: string }) {
  return (
    <div className="kd-work-page">
      <p className="kd-work-note">
        Reading {what} from {from}…
      </p>
      {[2, 5].map((rows) => (
        <div key={rows} className="kd-work-bones" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the bars are all alike and never move.
            <span key={i}>
              <i />
              <i />
              <i />
              <i />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
