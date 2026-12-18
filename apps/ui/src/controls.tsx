import React from 'react';

/** On/off switch for settings (checkboxes are kept for multi-select lists). */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange(v: boolean): void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="switch-thumb" />
    </button>
  );
}

/** Two to four mutually exclusive options, in place of a dropdown. */
export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: readonly (readonly [T, string])[]; onChange(v: T): void; label: string;
}) {
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = options[(i + d + options.length) % options.length][0];
    onChange(next);
    (e.currentTarget.parentElement?.children[(i + d + options.length) % options.length] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text], i) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1}
          className={v === value ? 'on' : ''} onClick={() => onChange(v)} onKeyDown={(e) => move(e, i)}>{text}</button>
      ))}
    </div>
  );
}

/** A labelled row inside a settings group card. */
export function SettingRow({ title, hint, children }: { title: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="srow">
      <div className="srow-label">{title}{hint && <small>{hint}</small>}</div>
      {children}
    </div>
  );
}

export function Group({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section className="sgroup" id={id}>
      <h3>{title}</h3>
      <div className="sgroup-card">{children}</div>
    </section>
  );
}
