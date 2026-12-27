import { Plus } from "lucide-react";
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export interface WorkbenchMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface WorkbenchAddMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: readonly WorkbenchMenuAction[];
  onSelect: (id: string) => void;
}

function menuItems(menu: HTMLDivElement | null) {
  return Array.from(menu?.querySelectorAll<HTMLButtonElement>("button[role=menuitem]") ?? []);
}

export function WorkbenchAddMenu({ open, onOpenChange, actions, onSelect }: WorkbenchAddMenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const startAtLast = useRef(false);
  const wasVisible = useRef(false);
  const menuHadFocus = useRef(false);
  const menuId = useId();
  const available = actions.some(action => !action.disabled);
  const visible = open && available;

  useLayoutEffect(() => {
    const doc = root.current?.ownerDocument;
    const lostFocus = menuHadFocus.current && doc?.activeElement === doc?.body;
    if (visible && (!wasVisible.current || lostFocus)) {
      const items = menuItems(menu.current);
      (startAtLast.current ? items.at(-1) : items[0])?.focus();
      startAtLast.current = false;
    } else if (!visible && lostFocus) {
      trigger.current?.focus({ preventScroll: true });
    }
    if (!visible) menuHadFocus.current = false;
    wasVisible.current = visible;
  }, [visible, actions]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!visible || !element) return;
    const doc = element.ownerDocument;
    const closeOutside = (event: PointerEvent) => {
      if (event.composedPath().includes(element)) return;
      menuHadFocus.current = false;
      onOpenChange(false);
    };
    doc.addEventListener("pointerdown", closeOutside, true);
    return () => doc.removeEventListener("pointerdown", closeOutside, true);
  }, [visible, onOpenChange]);

  function closeToTrigger() {
    trigger.current?.focus({ preventScroll: true });
    onOpenChange(false);
  }

  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const last = event.key === "ArrowUp";
    if (visible) {
      const items = menuItems(menu.current);
      (last ? items.at(-1) : items[0])?.focus();
    } else {
      startAtLast.current = last;
      onOpenChange(true);
    }
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeToTrigger();
      return;
    }
    if (event.key === "Tab") {
      closeToTrigger();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = menuItems(menu.current);
    if (!items.length) return;
    const current = items.findIndex(item => item === event.target);
    const step = event.key === "ArrowUp" ? -1 : 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (current + items.length + step) % items.length;
    event.preventDefault();
    items[next].focus();
  }

  if (!available) return null;
  return <div className="oe-workspace-add" ref={root}>
    <button type="button" className="oe-workspace-icon-button oe-workspace-add-trigger" ref={trigger}
      aria-label="更多操作" aria-haspopup="menu" aria-expanded={visible} aria-controls={visible ? menuId : undefined}
      onClick={() => { startAtLast.current = false; onOpenChange(!visible); }} onKeyDown={onTriggerKey}>
      <Plus aria-hidden="true" />
    </button>
    {visible && <div className="oe-workspace-add-menu" role="menu" id={menuId} aria-label="更多操作" ref={menu}
      onFocusCapture={() => { menuHadFocus.current = true; }} onKeyDown={onMenuKey}>
      {actions.map(({ id, label, icon, disabled }) => <button key={id} type="button" role="menuitem"
        tabIndex={-1} aria-disabled={disabled || undefined} onClick={() => {
          if (disabled) return;
          closeToTrigger();
          onSelect(id);
        }}>{icon && <span aria-hidden="true">{icon}</span>}{label}</button>)}
    </div>}
  </div>;
}
