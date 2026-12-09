import type {
  AuditEvent,
  Clause,
  ClauseAudit,
  MetaData,
  MissingClause,
  Negotiation,
  SummaryData,
  TriageData,
} from "../types/events";

export interface AuditErrorItem {
  code: string;
  message: string;
  clause_id?: string;
}

export interface AuditState {
  status: "idle" | "streaming" | "done" | "error";
  meta?: MetaData;
  normalizedText: string;
  clauses: Clause[];
  results: Record<string, ClauseAudit>;
  safeIds: string[];
  triage?: TriageData;
  missing: MissingClause[];
  summary?: SummaryData;
  errors: AuditErrorItem[];
  failMessage?: string;
}

export type AuditAction =
  | { type: "reset" }
  | { type: "start" }
  | { type: "fail"; message: string }
  | { type: "event"; event: AuditEvent }
  | { type: "patch_negotiation"; clauseId: string; negotiation: Negotiation };

export const initialAuditState: AuditState = {
  status: "idle",
  normalizedText: "",
  clauses: [],
  results: {},
  safeIds: [],
  missing: [],
  errors: [],
};

export function auditReducer(state: AuditState, action: AuditAction): AuditState {
  switch (action.type) {
    case "reset":
      return initialAuditState;
    case "start":
      return {
        ...initialAuditState,
        status: "streaming",
      };
    case "fail":
      return {
        ...state,
        status: "error",
        failMessage: action.message,
      };
    case "patch_negotiation": {
      const target = state.results[action.clauseId];
      if (!target) {
        return state;
      }
      return {
        ...state,
        results: {
          ...state.results,
          [action.clauseId]: {
            ...target,
            negotiation: action.negotiation,
          },
        },
      };
    }
    case "event": {
      const ev = action.event;
      switch (ev.event) {
        case "meta":
          return { ...state, meta: ev.data };
        case "clauses":
          return {
            ...state,
            normalizedText: ev.data.normalized_text,
            clauses: ev.data.clauses,
          };
        case "triage":
          return { ...state, triage: ev.data };
        case "safe_clauses":
          return { ...state, safeIds: ev.data.clause_ids };
        case "clause_result":
          return {
            ...state,
            results: {
              ...state.results,
              [ev.data.clause_id]: ev.data,
            },
          };
        case "missing_clauses":
          return { ...state, missing: ev.data.items };
        case "summary":
          return { ...state, summary: ev.data };
        case "error":
          return { ...state, errors: [...state.errors, ev.data] };
        case "done":
          return { ...state, status: "done" };
      }
    }
  }
}
