export type ContractType = "rental" | "labor" | "internship";
export type RiskLevel = "high" | "medium" | "low" | "safe";
export type Domain = "rental" | "labor" | "internship" | "general";
export type RetrievalMode = "hybrid" | "bm25_enhanced_fallback" | "none";

export interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
}

export interface Clause {
  clause_id: string;
  index: number;
  title: string | null;
  text: string;
  start: number;
  end: number;
}

export interface RetrievedChunk {
  chunk_id: string;
  law_name: string;
  article_no: string;
  content: string;
  bm25_rank: number | null;
  vector_rank: number | null;
  trap_rank: number | null;
  rrf_score: number;
}

export interface CitationRef {
  law_name: string;
  article_no: string;
  chunk_id?: string | null;
  content?: string | null;
}

export interface RuleFinding {
  rule_id: string;
  severity: "high" | "medium" | "low";
  basis: "statute" | "judicial_interpretation" | "heuristic";
  message: string;
  citations: CitationRef[];
  inputs: Record<string, unknown>;
  clause_ids: string[];
}

export interface GlobalFacts {
  contract_term_months?: number | null;
  open_ended?: boolean | null;
  probation_months?: number | null;
  regular_salary?: number | null;
  probation_salary?: number | null;
  monthly_rent?: number | null;
  deposit_months?: number | null;
  penalty_amount?: number | null;
  penalty_months_of_rent?: number | null;
  training_cost?: number | null;
  service_period_months?: number | null;
  non_compete_months?: number | null;
  non_compete_compensation_monthly?: number | null;
  deposit_forfeit_unconditional?: boolean | null;
  injury_exemption?: boolean | null;
  worker_penalty_clause?: boolean | null;
  is_graduated?: boolean | null;
  weekly_hours?: number | null;
  withhold_documents?: boolean | null;
  charges_deposit_to_worker?: boolean | null;
  withhold_stipend_on_quit?: boolean | null;
  fact_sources: Record<string, string[]>;
}

export interface Negotiation {
  polite: string;
  firm: string;
  suggested_revision: string;
}

export interface VerifierIssue {
  kind: "citation_not_allowed" | "quote_not_in_clause" | "rule_conflict";
  detail: string;
}

export interface VerifierReport {
  passed: boolean;
  retried: boolean;
  issues: VerifierIssue[];
  removed_citations: CitationRef[];
  level_upgraded: boolean;
}

export interface ClauseTrace {
  retrieval_mode: RetrievalMode;
  retrieved: RetrievedChunk[];
  rule_findings: RuleFinding[];
  verifier: VerifierReport;
  raw_citations: CitationRef[];
  latency_ms: number;
  usage: Usage;
}

export interface ClauseAudit {
  clause_id: string;
  risk_level: RiskLevel;
  title: string;
  analysis: string;
  evidence_quote: string;
  quote_start: number | null;
  quote_end: number | null;
  citations: CitationRef[];
  citation_verified: boolean;
  risk_tags: string[];
  negotiation: Negotiation | null;
  trace: ClauseTrace;
}

export interface MissingClause {
  item_id: string;
  name: string;
  why: string;
  suggestion: string;
  severity: "medium" | "low";
}

export interface MetaData {
  request_id: string;
  contract_type: ContractType;
  retrieval_mode: RetrievalMode;
  chat_model: string;
}

export interface ClausesData {
  normalized_text: string;
  clauses: Clause[];
}

export interface TriageData {
  facts: GlobalFacts;
  suspect_clause_ids: string[];
  rule_findings: RuleFinding[];
  skipped_suspect_ids: string[];
}

export interface SafeClausesData {
  clause_ids: string[];
}

export interface MissingClausesData {
  items: MissingClause[];
}

export interface SummaryData {
  overall_risk: "high" | "medium" | "low";
  counts: {
    high: number;
    medium: number;
    low: number;
    safe: number;
  };
  usage: Usage;
  latency_ms: number;
}

export interface ErrorEventData {
  code: string;
  message: string;
  clause_id?: string;
}

export type AuditEvent =
  | { event: "meta"; data: MetaData }
  | { event: "clauses"; data: ClausesData }
  | { event: "triage"; data: TriageData }
  | { event: "safe_clauses"; data: SafeClausesData }
  | { event: "clause_result"; data: ClauseAudit }
  | { event: "missing_clauses"; data: MissingClausesData }
  | { event: "summary"; data: SummaryData }
  | { event: "error"; data: ErrorEventData }
  | { event: "done"; data: Record<string, never> };

export type FollowUpEvent =
  | { event: "tool_call"; data: { name: string; args: Record<string, unknown>; result_preview: string } }
  | { event: "token"; data: { text: string } }
  | { event: "done"; data: { usage: Usage } }
  | { event: "error"; data: { code: string; message: string } };

export interface ByokTestResult {
  chat_ok: boolean;
  embed_ok: boolean | null;
  vision_configured: boolean;
  retrieval_mode: RetrievalMode;
  error: string | null;
}

export interface ByokModelsResult {
  supported: boolean;
  chat_models: string[];
  vision_models: string[];
  embed_models: string[];
  indexed_embed_models: string[];
  all_models: string[];
  error: string | null;
}

export type CompareVerdict = "new_trap" | "risk_persists" | "risk_resolved" | "neutral";
export type ChangeType = "modified" | "added" | "removed";

export interface ClauseChangeInput {
  change_id: string;
  change_type: ChangeType;
  v1_text: string;
  v2_text: string;
}

export interface CompareMetaData {
  request_id: string;
  contract_type: ContractType;
  retrieval_mode: RetrievalMode;
  chat_model: string;
  changed_count: number;
  unchanged_count: number;
}

export interface CompareTriageData {
  facts: GlobalFacts;
  rule_findings: RuleFinding[];
  unbound_rule_findings: RuleFinding[];
  audited_change_ids: string[];
  skipped_change_ids: string[];
}

export interface CompareClauseResult {
  change_id: string;
  change_type: ChangeType;
  verdict: CompareVerdict;
  risk_level: RiskLevel;
  title: string;
  change_summary: string;
  analysis: string;
  evidence_quote: string;
  quote_start: number | null;
  quote_end: number | null;
  citations: CitationRef[];
  citation_verified: boolean;
  risk_tags: string[];
  negotiation: Negotiation | null;
  trace: ClauseTrace;
}

export interface CompareSummaryData {
  overall_verdict: CompareVerdict;
  verdict_counts: Record<CompareVerdict, number>;
  risk_counts: {
    high: number;
    medium: number;
    low: number;
    safe: number;
  };
  changed_count: number;
  unchanged_count: number;
  estimated_saved_pct: number;
  usage: Usage;
  latency_ms: number;
}

export type CompareEvent =
  | { event: "meta"; data: CompareMetaData }
  | { event: "compare_triage"; data: CompareTriageData }
  | { event: "change_result"; data: CompareClauseResult }
  | { event: "compare_summary"; data: CompareSummaryData }
  | { event: "error"; data: ErrorEventData & { change_id?: string; fatal?: boolean } }
  | { event: "done"; data: Record<string, never> };
