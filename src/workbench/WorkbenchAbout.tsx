import { useId, useLayoutEffect, useRef } from "react";
import { Info, X } from "lucide-react";

export function WorkbenchAbout({ active, open, onOpenChange, applicationVersion }: {
  active: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationVersion: string;
}) {
  const dialogId = useId();
  const titleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const openedBy = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!active || !open) {
      if (element.open) element.close();
      if (!active && open) onOpenChange(false);
      return;
    }
    if (!element.open) {
      openedBy.current = trigger.current;
      element.showModal();
      close.current?.focus({ preventScroll: true });
    }
  }, [active, onOpenChange, open]);

  return <>
    {active && <button ref={trigger} className="v21-about-trigger" type="button" title="关于 OneEarth" aria-label="关于 OneEarth"
      aria-haspopup="dialog" aria-controls={dialogId} onClick={() => onOpenChange(true)}><Info size={17} strokeWidth={1.7} aria-hidden="true" /></button>}
    <dialog ref={dialog} id={dialogId} className="v21-about" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onOpenChange(false); }}
      onClose={event => {
        if (event.currentTarget.open) return;
        onOpenChange(false);
        const origin = openedBy.current;
        openedBy.current = null;
        if (active && origin && origin === trigger.current) origin.focus({ preventScroll: true });
      }}
      onKeyDown={event => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        event.preventDefault();
        close.current?.focus({ preventScroll: true });
      }}>
      <div className="v21-about-head">
        <h3 id={titleId}>关于 OneEarth</h3>
        <button ref={close} className="v21-about-close" type="button" aria-label="关闭"
          onClick={() => onOpenChange(false)}><X size={17} strokeWidth={1.7} aria-hidden="true" /></button>
      </div>
      <p>让地球成为一个整体，可被理解，可被计算。</p>
      <p>数据是核心，研究是目的，AI 是实现方式。在数据地球上按研究区、科研问题与数据关系浏览全球科学数据，并在同一工作台中核查原文依据、对照研究与目录范围。</p>
      <small className="v21-about-meta">OneEarth {applicationVersion} · 设计系统 V2.1 · 字体 Inter（SIL OFL 1.1）</small>
    </dialog>
  </>;
}
