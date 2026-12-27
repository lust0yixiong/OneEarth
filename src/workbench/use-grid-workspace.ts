import { useCallback, useEffect, useReducer, useRef } from "react";
import { accountSignal } from "../domain/account-runtime";
import { selectedCoverageState, type coverageAccess, type CoverageHead } from "./coverage";
import { emptyGridWorkspace, gridFailure, gridWorkspace, type GridAction, type GridLocation, type GridRequest, type GridSide } from "./grid-workspace";

function useCellReceipt(access: ReturnType<typeof coverageAccess>, request: GridRequest | undefined,
  changed: boolean, side: GridSide, dispatch: (action: GridAction) => void) {
  useEffect(() => {
    if (!request || changed) return;
    const local = new AbortController();
    const signal = AbortSignal.any([local.signal, accountSignal]);
    const { sequence, selection, filters } = request;
    void (async () => {
      try {
        const head = request.head ?? await access.head(signal);
        const data = await access.materials(head, filters, selection, signal, request.batch);
        if (!signal.aborted) dispatch({ type: "receipt", side, receipt: { sequence, head, data } });
      } catch (error) {
        if (!signal.aborted) dispatch({ type: "receipt", side, receipt: { sequence, failure: gridFailure(error) } });
      }
    })();
    return () => local.abort();
  }, [access, request, changed, side, dispatch]);
}

export function useGridWorkspace(access: ReturnType<typeof coverageAccess>, head?: CoverageHead, denied = false) {
  const [state, dispatch] = useReducer(gridWorkspace, emptyGridWorkspace);
  const sequence = useRef(0);
  // Track confirmed request heads as well as already-received material heads.
  const changed = (side: GridSide) => {
    const { request, receipt } = state.slots[side] ?? {};
    const bound = request?.head ?? (receipt && "head" in receipt ? receipt.head : undefined);
    return selectedCoverageState(bound, head) === "changed";
  };
  useCellReceipt(access, state.slots.A?.request, denied || changed("A"), "A", dispatch);
  useCellReceipt(access, state.slots.B?.request, denied || changed("B"), "B", dispatch);

  const open = useCallback((A: GridLocation, latest?: CoverageHead, B?: GridLocation) => {
    const request = (location: GridLocation): GridRequest => ({ ...location, sequence: ++sequence.current, head: latest });
    dispatch({ type: "open", A: request(A), ...(B && { B: request(B) }) });
  }, []);
  const replace = useCallback((side: GridSide, location: GridLocation, latest?: CoverageHead) => {
    dispatch({ type: "replace", side, request: { ...location, sequence: ++sequence.current, head: latest } });
  }, []);
  useEffect(() => {
    if (!denied) return;
    for (const side of ["A", "B"] as const) {
      const request = state.slots[side]?.request;
      if (!request) continue;
      dispatch({ type: "receipt", side, receipt: { sequence: request.sequence,
        failure: { kind: "denied", message: "当前工作区无法读取此覆盖。" } } });
    }
  }, [denied, state.slots.A?.request, state.slots.B?.request]);

  const focus = useCallback((side: GridSide) => dispatch({ type: "focus", side }), []);
  const clear = useCallback(() => dispatch({ type: "clear" }), []);
  return { state, open, replace, focus, clear };
}
