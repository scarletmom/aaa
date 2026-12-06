import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api } from "../lib/api.js";
import { Button, Switch, TextInput } from "../ui/controls.jsx";
import { Field, SaveBar } from "../ui/form.jsx";
import { useFeedback } from "../ui/overlays.jsx";
import { SetupNotice, isSetupError } from "../ui/site.jsx";
import { DetailsBack } from "../layout/headerBack.jsx";

const cents = (amount) => (amount === null || amount === undefined ? "" : (amount / 100).toFixed(2));

let nextKey = 0;
const toRow = (plan) => ({
  key: ++nextKey,
  id: plan.id,
  name: plan.name,
  price: cents(plan.amount),
  originalPrice: cents(plan.originalAmount),
  days: plan.days === null ? "" : String(plan.days),
  badge: plan.badge,
  featured: plan.featured,
  enabled: plan.enabled,
});
const newRow = () => ({ key: ++nextKey, id: "", name: "", price: "", originalPrice: "", days: "30", badge: "", featured: false, enabled: true });

const FIELDS = ["id", "name", "price", "originalPrice", "days", "badge", "featured", "enabled"];
const sameRows = (a, b) => a.length === b.length && a.every((row, i) => FIELDS.every((field) => row[field] === b[i][field]));

function percentOff(row) {
  const price = Number(row.price);
  const original = Number(row.originalPrice);
  if (!row.originalPrice || !(original > price) || !(price > 0)) return 0;
  return Math.floor((1 - price / original) * 100);
}

/** How the blogsite will show the row, so a discount can be checked before saving. */
function PlanPreview({ row }) {
  const off = percentOff(row);
  const badge = row.badge || (off >= 1 ? `${off}% off` : "");
  return (
    <p className="plan-preview">
      <span className="plan-preview-name">{row.name || "Untitled plan"}</span>
      {badge && <span className="plan-preview-badge">{badge}</span>}
      <span className="plan-preview-period">{row.days ? `${row.days} days of Pro` : "Pay once, Pro forever"}</span>
      <span className="plan-preview-price">
        {off >= 1 && <s>${row.originalPrice}</s>}
        {row.price ? `$${row.price}` : "—"}
      </span>
    </p>
  );
}

export default function ProPlans() {
  const { confirm, toast } = useFeedback();
  const [rows, setRows] = useState(null);
  const [saved, setSaved] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [setupNeeded, setSetupNeeded] = useState(false);

  const load = (plans) => {
    const loaded = plans.map(toRow);
    setRows(loaded);
    setSaved(loaded);
  };

  useEffect(() => {
    api("/api/pro-plans")
      .then(load)
      .catch((err) => (isSetupError(err) ? setSetupNeeded(true) : toast(err.message, "error")));
  }, []);

  const dirty = rows && saved && !sameRows(rows, saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Errors are keyed by row position, so any change that moves rows clears them all.
  const update = (index, patch) => {
    setRows((current) =>
      current.map((row, i) => {
        if (i === index) return { ...row, ...patch };
        return patch.featured ? { ...row, featured: false } : row;
      })
    );
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(patch)) delete next[`${index}.${field}`];
      delete next.plans;
      return next;
    });
  };

  const move = (index, step) => {
    setRows((current) => {
      const next = [...current];
      [next[index], next[index + step]] = [next[index + step], next[index]];
      return next;
    });
    setErrors({});
  };

  const remove = async (index) => {
    const row = rows[index];
    const ok = await confirm({
      title: `Remove ${row.name || "this plan"}?`,
      description: "It leaves the site when you save. Anyone already paying for it still gets what they bought. To pause it instead, turn off On sale.",
      confirmLabel: "Remove plan",
      danger: true,
    });
    if (!ok) return;
    setRows((current) => current.filter((_, i) => i !== index));
    setErrors({});
  };

  const save = async () => {
    setSaving(true);
    try {
      const plans = await api("/api/pro-plans", { method: "PUT", body: { plans: rows } });
      load(plans);
      setErrors({});
      toast("Plans saved. The site shows them within a minute.");
    } catch (err) {
      if (err.errors) setErrors(err.errors);
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (setupNeeded) {
    return (
      <div className="home">
        <SetupNotice />
      </div>
    );
  }

  if (!rows) return <div className="home editor-skeleton" />;

  return (
    <div className="home details">
      <div className="details-head">
        <DetailsBack to="/settings" label="Settings" title="Pro plans" />
        <div className="details-title-row">
          <h1 className="page-title">Pro plans</h1>
        </div>
        <p className="form-hint">
          The Member Pro plans buyers choose from, top to bottom as shown here. Prices are in US dollars. Each checkout keeps the price and length it
          started with, so changes only apply to new purchases.
        </p>
      </div>

      <form
        className="details-body details-single"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="details-form">
          {errors.plans && (
            <p className="form-error" role="alert">
              {errors.plans}
            </p>
          )}

          {rows.map((row, index) => {
            const error = (field) => errors[`${index}.${field}`];
            return (
              <section key={row.key} className={`plan-card${row.enabled ? "" : " is-off"}`} aria-label={row.name || "New plan"}>
                <div className="plan-card-head">
                  <PlanPreview row={row} />
                  <div className="plan-card-tools">
                    <Button variant="ghost" size="sm" icon={ArrowUp} aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)} />
                    <Button variant="ghost" size="sm" icon={ArrowDown} aria-label="Move down" disabled={index === rows.length - 1} onClick={() => move(index, 1)} />
                    <Button variant="ghost" size="sm" icon={Trash2} aria-label="Remove plan" onClick={() => remove(index)} />
                  </div>
                </div>

                <div className="form-grid">
                  <Field label="Name" htmlFor={`plan-name-${row.key}`} error={error("name")}>
                    <TextInput id={`plan-name-${row.key}`} value={row.name} maxLength={40} placeholder="3 months" onChange={(e) => update(index, { name: e.target.value })} />
                  </Field>
                  <Field label="Length in days" htmlFor={`plan-days-${row.key}`} hint="Empty for lifetime." error={error("days")}>
                    <TextInput id={`plan-days-${row.key}`} inputMode="numeric" value={row.days} placeholder="Lifetime" onChange={(e) => update(index, { days: e.target.value.replace(/\D/g, "") })} />
                  </Field>
                  <Field label="Price ($)" htmlFor={`plan-price-${row.key}`} hint="What the buyer pays." error={error("price")}>
                    <TextInput id={`plan-price-${row.key}`} inputMode="decimal" value={row.price} placeholder="2.99" onChange={(e) => update(index, { price: e.target.value.replace(/[^\d.]/g, "") })} />
                  </Field>
                  <Field label="Original price ($)" htmlFor={`plan-original-${row.key}`} hint="Optional. Set it to show a discount: crossed out next to the price." error={error("originalPrice")}>
                    <TextInput
                      id={`plan-original-${row.key}`}
                      inputMode="decimal"
                      value={row.originalPrice}
                      placeholder="No discount"
                      onChange={(e) => update(index, { originalPrice: e.target.value.replace(/[^\d.]/g, "") })}
                    />
                  </Field>
                  <Field label="Badge" htmlFor={`plan-badge-${row.key}`} hint="Optional, e.g. Diwali offer. Empty shows the discount or savings by itself." error={error("badge")}>
                    <TextInput id={`plan-badge-${row.key}`} value={row.badge} maxLength={24} placeholder="Automatic" onChange={(e) => update(index, { badge: e.target.value })} />
                  </Field>
                  <div className="plan-card-switches">
                    <Switch checked={row.enabled} onChange={(enabled) => update(index, { enabled })} label="On sale" />
                    <Switch checked={row.featured} onChange={(featured) => update(index, { featured })} label="Highlight as recommended" />
                  </div>
                </div>
              </section>
            );
          })}

          <div>
            <Button icon={Plus} onClick={() => setRows((current) => [...current, newRow()])} disabled={rows.length >= 8}>
              Add plan
            </Button>
          </div>
          <button type="submit" hidden />
        </div>
      </form>
      <SaveBar dirty={dirty} saving={saving} canSave={dirty} onUndo={() => { setRows(saved); setErrors({}); }} onSave={save} />
    </div>
  );
}
