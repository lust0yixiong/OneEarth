import { ChevronDown } from "lucide-react";
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export interface WorkbenchComposerAction {
  id: string;
  label: string;
  icon?: ReactNode;
  panel: ReactNode;
}

export interface WorkbenchComposerProps {
  input: ReactNode;
  modeControl?: ReactNode;
  actions?: readonly WorkbenchComposerAction[];
  activeAction?: string;
  onActiveActionChange: (id: string | undefined) => void;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  draftPreview?: string;
  autoSize?: boolean;
  notice?: ReactNode;
  suggestions?: ReactNode;
}

const editorSelector = "textarea[data-workspace-editor]";
const writerActionSelector = 'button[data-workspace-input-control="send"], button.oe-workspace-add-trigger, .oe-workspace-mode button';

export function retainEditorOnMouseDown(input: {
  editing: boolean; editorFocused: boolean; button: number; disabled: boolean; control: boolean; cancelled: boolean;
}) {
  return input.editing && input.editorFocused && input.control && input.button === 0 && !input.disabled && !input.cancelled;
}

function sizeEditor(editor: HTMLTextAreaElement) {
  if (CSS.supports("field-sizing", "content")) return;
  editor.style.setProperty("--oe-workspace-editor-height", "0px");
  editor.style.setProperty("--oe-workspace-editor-height", `${editor.scrollHeight}px`);
}

export function WorkbenchComposer({ input, modeControl, actions, activeAction, onActiveActionChange,
  editing, onEditingChange, draftPreview, autoSize = true, notice, suggestions }: WorkbenchComposerProps) {
  const active = actions?.find(action => action.id === activeAction);
  const owner = useRef<HTMLElement>(null);
  const writer = useRef<HTMLDivElement>(null);
  const activeTrigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelHadFocus = useRef(false);
  const composing = useRef(false);
  const panelId = useId();
  const preview = !editing && draftPreview?.includes("\n") ? draftPreview.replace(/\s+/g, " ").trim() : "";

  useLayoutEffect(() => {
    if (!editing || !autoSize) return;
    const editor = writer.current?.querySelector<HTMLTextAreaElement>(editorSelector);
    if (editor) sizeEditor(editor);
  });

  useLayoutEffect(() => {
    const element = writer.current;
    if (!editing || !autoSize || !element || CSS.supports("field-sizing", "content")) return;
    const editor = element.querySelector<HTMLTextAreaElement>(editorSelector);
    if (!editor) return;
    let width = editor.clientWidth;
    let inset = getComputedStyle(editor).paddingInlineEnd;
    const observer = new ResizeObserver(() => {
      const nextInset = getComputedStyle(editor).paddingInlineEnd;
      if (width === editor.clientWidth && inset === nextInset) return;
      width = editor.clientWidth;
      inset = nextInset;
      sizeEditor(editor);
    });
    observer.observe(editor);
    return () => observer.disconnect();
  }, [editing, autoSize]);

  useLayoutEffect(() => {
    const element = owner.current;
    if (!active && panelHadFocus.current && element && element.ownerDocument.activeElement === element.ownerDocument.body) {
      element.focus({ preventScroll: true });
    }
    if (!active) panelHadFocus.current = false;
  }, [active]);

  function dismissShelf() {
    activeTrigger.current?.focus({ preventScroll: true });
    onActiveActionChange(undefined);
  }

  function dismissAndBlur(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (editing && event.target instanceof HTMLTextAreaElement && event.target.matches(editorSelector)) {
      event.preventDefault();
      event.stopPropagation();
      event.target.blur();
    } else if (active) {
      event.preventDefault();
      event.stopPropagation();
      dismissShelf();
    }
  }

  return <section className="oe-workspace-composer" ref={owner} tabIndex={-1} aria-label="全局输入"
    data-expanded={!!active} onKeyDown={dismissAndBlur}
    onMouseDown={event=>{
      // Blurring the textarea collapses the editor before pointerup. Keep the
      // pressed shelf action under the pointer until it has handled the click.
      if(editing && event.button===0 && event.target instanceof Element &&
        event.target.closest(".oe-workspace-shelf button, .oe-workspace-composer-notice button") &&
        event.currentTarget.ownerDocument.activeElement?.matches(editorSelector)) event.preventDefault();
    }}>
    {notice && <div className="oe-workspace-composer-notice">{notice}</div>}
    {!!actions?.length && <div className="oe-workspace-shelf">
      <div className="oe-workspace-summary">
        <div className="oe-workspace-summary-actions" role="group" aria-label="研究条件">
          {actions.map(action => {
            const selected = active?.id === action.id;
            return <button key={action.id} ref={selected ? activeTrigger : undefined} type="button"
              className="oe-workspace-summary-action" aria-expanded={selected} aria-controls={selected ? panelId : undefined}
              onClick={() => onActiveActionChange(selected ? undefined : action.id)}>
              {action.icon && <span aria-hidden="true">{action.icon}</span>}
              {action.label}
            </button>;
          })}
        </div>
        {active && <button className="oe-workspace-icon-button oe-workspace-collapse" type="button"
          aria-label="收起操作区" aria-controls={panelId} onClick={dismissShelf}><ChevronDown aria-hidden="true" /></button>}
      </div>
      {active && <div key={active.id} id={panelId} className="oe-workspace-operation" role="region" ref={panel}
        aria-label={active.label} onFocusCapture={() => { panelHadFocus.current = true; }}
        onBlurCapture={event => { if (event.relatedTarget && !panel.current?.contains(event.relatedTarget)) panelHadFocus.current = false; }}>
        {active.panel}
      </div>}
    </div>}
    <div className="oe-workspace-writer" ref={writer} data-editing={editing} data-preview={!!preview} data-has-mode={!!modeControl}
      onFocus={event => { if (!editing && event.target.matches(editorSelector)) onEditingChange(true); }}
      onBlur={event => {
        if (!event.target.matches(editorSelector)) return;
        composing.current = false;
        if (editing) onEditingChange(false);
      }}
      onCompositionStart={event => { if (event.target instanceof Element && event.target.matches(editorSelector)) composing.current = true; }}
      onCompositionEnd={event => { if (event.target instanceof Element && event.target.matches(editorSelector)) composing.current = false; }}
      onSubmitCapture={event => {
        if (composing.current) { event.preventDefault(); event.stopPropagation(); }
      }}
      onMouseDownCapture={event => {
        const control = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(writerActionSelector) : null;
        const active = event.currentTarget.ownerDocument.activeElement;
        if (retainEditorOnMouseDown({
          editing, editorFocused: !!active?.matches(editorSelector) && event.currentTarget.contains(active),
          button: event.button, disabled: !!control?.disabled, control: !!control, cancelled: event.defaultPrevented || event.ctrlKey,
        })) {
          // Keep the editing row in place until normal click activation. This
          // cancels only the compatibility mouse event's default focus change.
          event.preventDefault();
        }
      }}>
      {input}
      {modeControl && <div className="oe-workspace-mode">{modeControl}</div>}
      {preview && <span className="oe-workspace-draft-preview" aria-hidden="true">{preview}</span>}
    </div>
    {suggestions && <div className="oe-workspace-suggestions">{suggestions}</div>}
  </section>;
}
