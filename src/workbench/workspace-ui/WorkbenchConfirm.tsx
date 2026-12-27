import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";

export interface WorkbenchConfirmAction {
  id: string;
  label: string;
  disabled?: boolean;
  primary?: boolean;
}

export interface WorkbenchConfirmProps {
  open: boolean;
  title: string;
  children?: ReactNode;
  actions: readonly WorkbenchConfirmAction[];
  onConfirm: (id: string) => void;
  onCancel: () => void;
  cancelLabel?: string;
  pending?: boolean;
  error?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

const focusable = ["a[href]", "button", "input", "select", "textarea", "summary", "[contenteditable=true]", "[tabindex]"].join(",");

function visibleFocusTarget(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.isConnected && !element.matches(":disabled")
    && !element.closest("[inert], [hidden]") && element.getClientRects().length > 0;
}

export function WorkbenchConfirm({ open, title, children, actions, onConfirm, onCancel,
  cancelLabel = "取消", pending = false, error, returnFocusRef }: WorkbenchConfirmProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const origin = element.ownerDocument.activeElement;
    if (!element.open) element.showModal();
    cancel.current?.focus({ preventScroll: true });
    return () => {
      if (element.open) element.close();
      const requested = returnFocusRef?.current ?? null;
      const target = visibleFocusTarget(requested) ? requested : origin;
      if (visibleFocusTarget(target)) target.focus({ preventScroll: true });
    };
  }, [open, returnFocusRef]);

  function keepTabInDialog(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(focusable))
      .filter(element => element.tabIndex >= 0 && visibleFocusTarget(element));
    const first = items[0];
    const last = items.at(-1);
    const focused = event.currentTarget.ownerDocument.activeElement;
    if (first && last && (!items.some(item => item === focused) || focused === (event.shiftKey ? first : last))) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  return <dialog className="oe-workspace-confirm" aria-labelledby={headingId} ref={dialog}
    aria-describedby={typeof children === "string" ? descriptionId : undefined} onKeyDown={keepTabInDialog}
    onCancel={event => { event.preventDefault(); if (!pending) onCancel(); }}>
    <h2 id={headingId}>{title}</h2>
    <div className="oe-workspace-confirm-content">
      {children != null && <div id={descriptionId} inert={pending}>{children}</div>}
      {error && <p role="alert" className="oe-workspace-confirm-error">{error}</p>}
      <div role="status" className="oe-workspace-confirm-pending">{pending ? "正在受理…" : ""}</div>
    </div>
    <div className="oe-workspace-confirm-actions" aria-busy={pending}>
      <button type="button" ref={cancel} aria-disabled={pending || undefined}
        onClick={() => { if (!pending) onCancel(); }}>{cancelLabel}</button>
      {actions.map(({ id, label, primary, disabled }) => <button key={id} type="button" data-primary={!!primary}
        disabled={disabled} aria-disabled={pending || undefined} onClick={() => { if (!pending && !disabled) onConfirm(id); }}>
        {label}
      </button>)}
    </div>
  </dialog>;
}
