import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, Clipboard, Download, ExternalLink, Link2, MapPin, ChartNoAxesColumn, ShieldCheck } from "lucide-react";
import type { ObjectAction, ObjectMode, ObjectSelection, ObjectViewState, ObjectSection, ObjectField } from "./types";

export type BodyMode = Exclude<ObjectMode, "compact">;
export type BodyProps = {
  mode: BodyMode;
  view?: ObjectViewState;
  actions: readonly ObjectAction[];
  change?: (view: ObjectViewState) => void;
  invoke?: (action: ObjectAction, selection?: ObjectSelection) => void;
};

export function Note({ children }: { children: ReactNode }) {
  return <p className="oe-ro-note" role="status">{children}</p>;
}

const actionIcons = {
  source: BookOpen, related: Link2, copy: Clipboard, download: Download, open: ExternalLink,
  acquire: ArrowUpRight, cite: BookOpen, plot: ChartNoAxesColumn, verify: ShieldCheck, map: MapPin,
};

export function Actions({ actions, invoke, selection, kinds, target, blocked }: Pick<BodyProps, "actions" | "invoke"> & {
  selection?: ObjectSelection;
  kinds?: readonly ObjectAction["kind"][];
  target?: string;
  blocked?: readonly ObjectAction["kind"][];
}) {
  if (!invoke) return null;
  const available = actions.filter(action => action.target === target && (!kinds || kinds.includes(action.kind)));
  if (!available.length) return null;
  const downloads = available.filter(action => action.kind === "download");
  const buttons = available.filter(action => action.kind !== "download" || downloads.length === 1);
  return <div className="oe-ro-actions" role="group" aria-label="对象操作">
    {buttons.map(action => {
      const Icon = actionIcons[action.kind];
      return <button key={action.id} type="button" className="oe-ro-control" disabled={blocked?.includes(action.kind)}
        onClick={() => invoke(action, selection)}><Icon aria-hidden="true" />{action.label}</button>;
    })}
    {downloads.length > 1 && <details className="oe-ro-menu">
      <summary className="oe-ro-control"><Download aria-hidden="true" />下载</summary>
      <div>{downloads.map(action => <button key={action.id} type="button" className="oe-ro-control"
        disabled={blocked?.includes(action.kind)} onClick={event => {
          const menu = event.currentTarget.closest("details");
          if (menu) { menu.open = false; menu.querySelector("summary")?.focus(); }
          invoke(action, selection);
        }}>{action.label}</button>)}</div>
    </details>}
  </div>;
}

export function Fields({ fields }: { fields: readonly ObjectField[] }) {
  if (!fields.length) return null;
  return <dl className="oe-ro-fields">{fields.map(({ label, value }) =>
    <div key={JSON.stringify([label, value])}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function Sections({ sections }: { sections: readonly ObjectSection[] }) {
  return <div className="oe-ro-sections">{sections.map(section => <section key={section.id}>
    <h4>{section.title}</h4>
    {section.text && <p className="oe-ro-text">{section.text}</p>}
    {section.fields && <Fields fields={section.fields} />}
  </section>)}</div>;
}

/** Adds or removes the current group while preserving IDs outside it. */
export function toggleIds(selected: readonly string[], group: readonly string[], checked: boolean) {
  const next = new Set(selected);
  for (const id of group) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  return [...next];
}
