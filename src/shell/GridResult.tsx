import { Files, X } from "lucide-react";
import type { ReactNode } from "react";
import { Result } from "./Result";

// The map owns the selection and catalogue revision. Only its result list moves.
export function GridResult({
  label,
  count,
  onClear,
  children,
}: {
  label: string;
  count?: number;
  onClear: () => void;
  children: ReactNode;
}) {
  const summary =
    count === undefined ? "正在核对空间索引" : "格内可定位数据集 " + count.toLocaleString() + " 种";
  return (
    <Result
      title={summary}
      icon={Files}
      source="空间索引"
      retain
      preview={{ prefix: "选中网格　", label, summary }}
      view={() => ({ kind: "ResourceList" })}
      extra={
        <button title="清除选格" aria-label="清除选格" onClick={onClear}>
          <X />
        </button>
      }
    >
      {() => <div className="oe-grid-content">{children}</div>}
    </Result>
  );
}
