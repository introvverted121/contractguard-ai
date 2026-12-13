from typing import Any, Literal

from pydantic import BaseModel, Field

ContractType = Literal["rental", "labor", "internship"]
RiskLevel = Literal["high", "medium", "low", "safe"]
Domain = Literal["rental", "labor", "internship", "general"]
RetrievalMode = Literal["hybrid", "bm25_enhanced_fallback", "none"]


class Usage(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0


class Clause(BaseModel):
    clause_id: str
    index: int
    title: str | None = None
    text: str
    start: int
    end: int


class KBChunk(BaseModel):
    chunk_id: str
    law_name: str
    law_key: str
    article_no: str
    article_num: int
    domain: list[Domain]
    risk_tags: list[str] = Field(default_factory=list)
    content: str
    source_url: str


class TrapPattern(BaseModel):
    trap_id: str
    domain: list[Domain]
    name: str
    signals: list[str]
    related_chunk_ids: list[str]
    explanation: str


class RetrievedChunk(BaseModel):
    chunk_id: str
    law_name: str
    article_no: str
    content: str
    bm25_rank: int | None = None
    vector_rank: int | None = None
    trap_rank: int | None = None
    rrf_score: float


class CitationRef(BaseModel):
    law_name: str
    article_no: str
    chunk_id: str | None = None
    content: str | None = None


class RuleFinding(BaseModel):
    rule_id: str
    severity: Literal["high", "medium", "low"]
    basis: Literal["statute", "judicial_interpretation", "heuristic"]
    message: str
    citations: list[CitationRef] = Field(default_factory=list)
    inputs: dict[str, Any] = Field(default_factory=dict)
    clause_ids: list[str] = Field(default_factory=list)


class GlobalFacts(BaseModel):
    contract_term_months: float | None = None
    open_ended: bool | None = None
    probation_months: float | None = None
    regular_salary: float | None = None
    probation_salary: float | None = None
    monthly_rent: float | None = None
    deposit_months: float | None = None
    penalty_amount: float | None = None
    penalty_months_of_rent: float | None = None
    training_cost: float | None = None
    service_period_months: float | None = None
    non_compete_months: float | None = None
    non_compete_compensation_monthly: float | None = None
    deposit_forfeit_unconditional: bool | None = None
    injury_exemption: bool | None = None
    worker_penalty_clause: bool | None = None
    is_graduated: bool | None = None
    weekly_hours: float | None = None
    withhold_documents: bool | None = None
    charges_deposit_to_worker: bool | None = None
    withhold_stipend_on_quit: bool | None = None
    fact_sources: dict[str, list[str]] = Field(default_factory=dict)


class TriageResult(BaseModel):
    facts: GlobalFacts = Field(default_factory=GlobalFacts)
    suspect_clause_ids: list[str] = Field(default_factory=list)


class Negotiation(BaseModel):
    polite: str
    firm: str
    suggested_revision: str


class ClauseAuditLLM(BaseModel):
    risk_level: RiskLevel
    title: str
    analysis: str
    evidence_quote: str
    citations: list[CitationRef] = Field(default_factory=list)
    risk_tags: list[str] = Field(default_factory=list)
    negotiation: Negotiation | None = None


class VerifierIssue(BaseModel):
    kind: Literal["citation_not_allowed", "quote_not_in_clause", "rule_conflict"]
    detail: str


class VerifierReport(BaseModel):
    passed: bool
    retried: bool
    issues: list[VerifierIssue] = Field(default_factory=list)
    removed_citations: list[CitationRef] = Field(default_factory=list)
    level_upgraded: bool = False


class ClauseTrace(BaseModel):
    retrieval_mode: RetrievalMode
    retrieved: list[RetrievedChunk] = Field(default_factory=list)
    rule_findings: list[RuleFinding] = Field(default_factory=list)
    verifier: VerifierReport
    raw_citations: list[CitationRef] = Field(default_factory=list)
    latency_ms: int
    usage: Usage


class ClauseAudit(BaseModel):
    clause_id: str
    risk_level: RiskLevel
    title: str
    analysis: str
    evidence_quote: str
    quote_start: int | None = None
    quote_end: int | None = None
    citations: list[CitationRef] = Field(default_factory=list)
    citation_verified: bool
    risk_tags: list[str] = Field(default_factory=list)
    negotiation: Negotiation | None = None
    trace: ClauseTrace


class MissingClause(BaseModel):
    item_id: str
    name: str
    why: str
    suggestion: str
    severity: Literal["medium", "low"]


class AuditRequest(BaseModel):
    text: str = Field(max_length=30000, min_length=20)
    contract_type: ContractType


class NegotiateRequest(BaseModel):
    contract_type: ContractType
    clause_text: str = Field(max_length=3000, min_length=1)
    analysis: str = Field(max_length=2000, min_length=1)


class FollowUpMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class FollowUpRequest(BaseModel):
    contract_type: ContractType
    clause_text: str = Field(max_length=3000, min_length=1)
    audit_summary: str = Field(max_length=2000)
    history: list[FollowUpMessage] = Field(default_factory=list, max_length=10)
    question: str = Field(max_length=500, min_length=1)


CompareVerdict = Literal["new_trap", "risk_persists", "risk_resolved", "neutral"]
ChangeType = Literal["modified", "added", "removed"]


class ClauseChangeInput(BaseModel):
    change_id: str = Field(min_length=1, max_length=64)
    change_type: ChangeType
    v1_text: str = Field(default="", max_length=3000)
    v2_text: str = Field(default="", max_length=3000)


class CompareAuditRequest(BaseModel):
    contract_type: ContractType
    v2_text: str = Field(min_length=20, max_length=30000)
    changes: list[ClauseChangeInput] = Field(min_length=1, max_length=15)
    unchanged_count: int = Field(default=0, ge=0)


class CompareClauseLLM(BaseModel):
    verdict: CompareVerdict
    risk_level: RiskLevel
    title: str
    change_summary: str
    analysis: str
    evidence_quote: str
    citations: list[CitationRef] = Field(default_factory=list)
    risk_tags: list[str] = Field(default_factory=list)
    negotiation: Negotiation | None = None


class CompareClauseResult(BaseModel):
    change_id: str
    change_type: ChangeType
    verdict: CompareVerdict
    risk_level: RiskLevel
    title: str
    change_summary: str
    analysis: str
    evidence_quote: str
    quote_start: int | None = None
    quote_end: int | None = None
    citations: list[CitationRef] = Field(default_factory=list)
    citation_verified: bool
    risk_tags: list[str] = Field(default_factory=list)
    negotiation: Negotiation | None = None
    trace: ClauseTrace
