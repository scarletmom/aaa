import { Checkbox } from "./controls.jsx";

/** Tick boxes with a "select all" on top. `items` are { value, label, note, disabled }; `picked` is a Set of values. */
export function PickList({ items, picked, onChange, label, columns = 1 }) {
  const open = items.filter((item) => !item.disabled);
  const count = open.filter((item) => picked.has(item.value)).length;
  const all = open.length > 0 && count === open.length;

  const toggle = (value, on) => {
    const next = new Set(picked);
    if (on) next.add(value);
    else next.delete(value);
    onChange(next);
  };

  return (
    <div className="pick-list" role="group" aria-label={label}>
      <div className="pick-list-head">
        <Checkbox
          checked={all ? true : count ? "indeterminate" : false}
          onChange={() => onChange(new Set(all ? [] : open.map((item) => item.value)))}
          label={label}
          disabled={!open.length}
        />
        <span className="muted mono">
          {count} / {items.length}
        </span>
      </div>
      <div className={`pick-list-items${columns > 1 ? " is-grid" : ""}`}>
        {items.map((item) => (
          <Checkbox
            key={item.value}
            checked={!item.disabled && picked.has(item.value)}
            onChange={(on) => toggle(item.value, on)}
            disabled={item.disabled}
            label={
              <span className="pick-text">
                <span className="pick-label">{item.label}</span>
                {item.note && <span className={item.disabled ? "pick-note is-problem" : "pick-note"}>{item.note}</span>}
              </span>
            }
          />
        ))}
      </div>
    </div>
  );
}
