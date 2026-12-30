import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Actions, Note, toggleIds, type BodyProps } from "./primitives";
import type { DataTablePayload, DataTableState, TableCell, TableRow } from "./types";

const collator = new Intl.Collator("zh-CN", { numeric: true });

function numeric(value: TableCell | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function compare(left: TableCell | undefined, right: TableCell | undefined) {
  if (numeric(left) && numeric(right)) return Math.sign(left - right);
  return collator.compare(String(left), String(right));
}

function missing(value: TableCell | undefined) {
  return value == null || (typeof value === "number" && !numeric(value));
}

function cellAt(row: TableRow, columnId: string) {
  return Object.hasOwn(row.cells, columnId) ? row.cells[columnId] : undefined;
}

export function tableRows(payload: Readonly<DataTablePayload>, state: DataTableState) {
  const minimum = state.minimum;
  const filterColumn = payload.columns.find(column => column.id === minimum?.columnId && payload.filterColumnIds?.includes(column.id));
  const limit = minimum?.value;
  const rows = filterColumn && limit !== undefined && Number.isFinite(limit)
    ? payload.rows.filter(row => {
      const value = cellAt(row, filterColumn.id);
      return numeric(value) && value >= limit;
    }) : payload.rows;
  const sort = state.sort;
  if (!sort || !payload.columns.some(column => column.id === sort.columnId)) return rows;
  return [...rows].sort((left, right) => {
    const a = cellAt(left, sort.columnId);
    const b = cellAt(right, sort.columnId);
    if (missing(a) || missing(b)) return Number(missing(a)) - Number(missing(b));
    return compare(a, b) * (sort.direction === "ascending" ? 1 : -1);
  });
}

export function TableBody({ payload, mode, view, change, actions, invoke }: BodyProps & { payload: Readonly<DataTablePayload> }) {
  const state: DataTableState = view?.kind === "table" ? view : { kind: "table" };
  const canvas = mode === "canvas";
  const preview = mode === "inline";
  const selectable = canvas && !!change;
  const { columns, locatedRowId } = payload;
  const allRows = tableRows(payload, state);
  const rows = preview ? payload.rows.slice(0, 3) : allRows;
  const showNumbers = payload.rows.some(row => row.number !== undefined);
  const showReferences = !preview && payload.rows.some(row => row.references?.length);
  const rowIds = allRows.map(row => row.id);
  const columnIds = columns.map(column => column.id);
  const selectedRows = new Set(state.rowIds);
  const effectiveRows = state.rowIds?.length ? rowIds.filter(id => selectedRows.has(id)) : rowIds;
  const selectedColumns = new Set(state.columnIds);
  const effectiveColumns = state.columnIds?.length ? columnIds.filter(id => selectedColumns.has(id)) : columnIds;
  const filterColumns = columns.filter(column => payload.filterColumnIds?.includes(column.id));
  const filterColumn = filterColumns.find(column => column.id === state.minimum?.columnId);
  const scroll = useRef<HTMLDivElement>(null);
  const located = useRef<HTMLTableRowElement>(null);
  const selectAll = useRef<HTMLInputElement>(null);
  const allChecked = rowIds.length > 0 && rowIds.every(id => selectedRows.has(id));
  const someChecked = rowIds.some(id => selectedRows.has(id));

  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = someChecked && !allChecked;
  }, [allChecked, someChecked]);

  useEffect(() => {
    const viewport = scroll.current;
    const row = located.current;
    if (mode !== "expanded" || !viewport || !row) return;
    const bounds = viewport.getBoundingClientRect();
    const cell = row.getBoundingClientRect();
    const header = viewport.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    if (cell.bottom > bounds.bottom || cell.top < bounds.top + header) {
      viewport.scrollTop += cell.top - bounds.top - header;
    }
  }, [mode, locatedRowId]);

  if (!columns.length) return <Note>原记录没有可显示的表头。</Note>;
  return <>
    {selectable && filterColumns.length > 0 && <details className="oe-ro-menu oe-ro-settings">
      <summary className="oe-ro-control">筛选</summary>
      <div><label>数值列 <select value={filterColumn?.id ?? ""} onChange={event => change({ ...state,
        minimum: event.currentTarget.value ? { columnId: event.currentTarget.value } : undefined })}>
        <option value="">全部</option>{filterColumns.map(column => <option key={column.id} value={column.id}>{column.label}</option>)}
      </select></label>
      {filterColumn && <form key={JSON.stringify([filterColumn.id, state.minimum?.value])} className="oe-ro-paging" onSubmit={event => {
        event.preventDefault(); event.stopPropagation();
        const input = event.currentTarget.elements.namedItem("minimum");
        if (!(input instanceof HTMLInputElement)) return;
        const value = input.valueAsNumber;
        change({ ...state, minimum: { columnId: filterColumn.id, value: Number.isFinite(value) ? value : undefined } });
      }}><label>下限 <input name="minimum" type="number" step="any" defaultValue={state.minimum?.value ?? ""} /></label>
        <button type="submit" className="oe-ro-control">应用</button>
      </form>}
      {filterColumn && <button type="button" className="oe-ro-control" onClick={() => change({ ...state, minimum: undefined })}>重置筛选</button>}
      </div>
    </details>}
    {rows.length > 0 && <div className="oe-ro-scroll oe-ro-table-scroll" ref={scroll} tabIndex={0} role="region" aria-label="数据表，可滚动">
      <table className="oe-ro-table">
        <thead><tr>
          {selectable && <th scope="col"><label className="oe-ro-check"><input ref={selectAll} type="checkbox" checked={allChecked}
            aria-label="选择当前结果的全部行" onChange={event => change({ ...state,
              rowIds: toggleIds(state.rowIds ?? [], rowIds, event.currentTarget.checked) })} /></label></th>}
          {showNumbers && <th scope="col">原行</th>}
          {columns.map(column => {
            const sort = state.sort?.columnId === column.id ? state.sort.direction : undefined;
            const SortIcon = sort === "ascending" ? ArrowUp : ArrowDown;
            const label = column.unit ? `${column.label}（${column.unit}）` : column.label;
            return <th key={column.id} scope="col" aria-sort={sort}>
              <div className="oe-ro-column">
                {selectable && <label className="oe-ro-check"><input type="checkbox" checked={selectedColumns.has(column.id)}
                  aria-label={`选择列 ${label}`} onChange={event => change({ ...state,
                    columnIds: toggleIds(state.columnIds ?? [], [column.id], event.currentTarget.checked) })} /></label>}
                {selectable ? <button type="button" className="oe-ro-control" onClick={() => change({ ...state,
                  sort: { columnId: column.id, direction: sort === "ascending" ? "descending" : "ascending" } })}>
                  {label}{sort && <SortIcon aria-hidden="true" />}</button> : label}
              </div>
            </th>;
          })}
          {showReferences && <th scope="col">来源</th>}
        </tr></thead>
        <tbody>{rows.map(row => {
          const isLocated = row.id === locatedRowId;
          const rowLabel = cellAt(row, columnIds[0]);
          return <tr key={row.id} ref={isLocated ? located : undefined} data-located={isLocated} data-selected={canvas && selectedRows.has(row.id)}>
            {selectable && <td><label className="oe-ro-check"><input type="checkbox" checked={selectedRows.has(row.id)}
              aria-label={row.number !== undefined ? `选择原行 ${row.number}` : missing(rowLabel) ? "选择此行" : `选择行 ${rowLabel}`} onChange={event => change({ ...state,
                rowIds: toggleIds(state.rowIds ?? [], [row.id], event.currentTarget.checked) })} /></label></td>}
            {showNumbers && <td>{row.number}</td>}
            {columnIds.map((id, index) => {
              const value = cellAt(row, id);
              const Cell = index === 0 ? "th" : "td";
              return <Cell key={id} data-column={id==="doi"?"doi":undefined} scope={index === 0 ? "row" : undefined}>
                {isLocated && index === 0 && <span className="oe-ro-sr">答复定位：</span>}
                {missing(value) ? <span aria-label="缺测">—</span> : value}
              </Cell>;
            })}
            {showReferences && <td>{row.references?.length ? <ul className="oe-ro-references">{row.references.map(reference =>
              <li key={JSON.stringify([reference.citationNumber, reference.label])}>
                {reference.citationNumber !== undefined && `[${reference.citationNumber}] `}{reference.label}
              </li>)}</ul> : null}</td>}
          </tr>;
        })}</tbody>
      </table>
    </div>}
    {!rows.length && <Note>{filterColumn ? "没有符合筛选条件的行。" : "原记录没有可显示的数据行。"}</Note>}
    {!rows.length && mode === "expanded" && filterColumn && change && <button type="button" className="oe-ro-control"
      onClick={() => change({ ...state, minimum: undefined })}>重置筛选</button>}
    {!preview && <Actions actions={actions} invoke={invoke} kinds={canvas ? undefined : ["source", "related", "copy", "download"]}
      blocked={!effectiveRows.length || !effectiveColumns.length ? ["plot","copy","download","cite"] : state.rowIds?.length ? undefined : ["cite"]}
      selection={{ rowIds: effectiveRows, columnIds: effectiveColumns }} />}
  </>;
}
