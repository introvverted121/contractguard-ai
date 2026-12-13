import type {
  CompareClauseResult,
  CompareEvent,
  CompareMetaData,
  CompareSummaryData,
  CompareTriageData,
} from "../types/events";

export interface CompareErrorItem {
  code: string;
  message: string;
  change_id?: string;
}

export interface CompareState {
  status: "idle" | "streaming" | "done" | "error";
  meta?: CompareMetaData;
  triage?: CompareTriageData;
  results: Record<string, CompareClauseResult>;
  summary?: CompareSummaryData;
  errors: CompareErrorItem[];
  failMessage?: string;
}

export type CompareAction =
  | { type: "reset" }
  | { type: "start" }
  | { type: "fail"; message: string }
  | { type: "event"; event: CompareEvent };

export const initialCompareState: CompareState = {
  status: "idle",
  results: {},
  errors: [],
};

export function compareReducer(state: CompareState, action: CompareAction): CompareState {
  switch (action.type) {
    case "reset":
      return initialCompareState;
    case "start":
      return {
        ...initialCompareState,
        status: "streaming",
      };
    case "fail":
      return {
        ...state,
        status: "error",
        failMessage: action.message,
      };
    case "event": {
      const ev = action.event;
      switch (ev.event) {
        case "meta":
          return { ...state, meta: ev.data };
        case "compare_triage":
          return { ...state, triage: ev.data };
        case "change_result":
          return {
            ...state,
            results: {
              ...state.results,
              [ev.data.change_id]: ev.data,
            },
          };
        case "compare_summary":
          return { ...state, summary: ev.data };
        case "error":
          return { ...state, errors: [...state.errors, ev.data] };
        case "done":
          return { ...state, status: "done" };
      }
    }
  }
}