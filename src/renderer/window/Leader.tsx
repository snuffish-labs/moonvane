import { Kbd } from "../../ui/components/Kbd.js";
import { leaderGroups } from "../keys.js";

/**
 * The which-key panel Space opens across the view's foot (plan M2 K3, board K-leader): the keys that can follow, in
 * four columns, each with the ⌘ key that does the same. It takes no focus; the window reads the next key.
 */
export function Leader({ mac }: { mac: boolean }) {
  return (
    <section className="kd-leader" aria-label="Keys after Space">
      <div className="kd-leader-head">
        <Kbd keys="Space" />
        <span aria-hidden="true">›</span>
        <span className="kd-leader-title">What next?</span>
        <span className="kd-leader-hint">
          A key below, or <Kbd keys="esc" />
        </span>
      </div>
      <div className="kd-leader-groups">
        {leaderGroups(mac).map((g) => (
          <div key={g.title} className="kd-leader-group">
            <h2 className="kd-leader-caps">{g.title}</h2>
            <dl>
              {g.keys.map((k) => (
                <div key={k.key} className="kd-leader-row">
                  <dt className="kd-leader-key">{k.key}</dt>
                  <dd>
                    {k.name}
                    {k.chip && <Kbd keys={k.chip} />}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
