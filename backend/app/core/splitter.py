import re

from app.models import Clause

_HEADING_LEVELS: list[re.Pattern[str]] = [
    re.compile(r"(?m)^\s*第[一二三四五六七八九十百零〇\d]+条"),
    re.compile(r"(?m)^\s*[一二三四五六七八九十]+[、.．]"),
    re.compile(r"(?m)^\s*\d+(?:\.\d+)*[、.．\s]"),
    re.compile(r"(?m)^\s*[（(][一二三四五六七八九十\d]+[)）]"),
]

_SENTENCE_END_RE = re.compile(r"[。；;]")
_UNNUMBERED_TARGET_CHARS = 50
_MAX_CLAUSE_CHARS = 600
_MIN_CLAUSE_CHARS = 8


def _trim_span(text: str, start: int, end: int) -> tuple[int, int] | None:
    while start < end and text[start].isspace():
        start += 1
    while end > start and text[end - 1].isspace():
        end -= 1
    return (start, end) if start < end else None


def _first_line_title(slice_text: str) -> str:
    first_line = slice_text.splitlines()[0].strip() if slice_text else ""
    return first_line[:30]


def _sentence_spans(text: str, start: int, end: int) -> list[tuple[int, int]]:
    """把 [start, end) 拆成按句末标点结尾的连续片段。"""
    spans: list[tuple[int, int]] = []
    cur = start
    for m in _SENTENCE_END_RE.finditer(text, start, end):
        s_end = m.end()
        if s_end > cur:
            spans.append((cur, s_end))
            cur = s_end
    if cur < end:
        spans.append((cur, end))
    return spans or [(start, end)]


def _split_unnumbered(text: str) -> list[tuple[int, int, str | None, bool]]:
    sents = _sentence_spans(text, 0, len(text))
    raw_spans: list[tuple[int, int, str | None, bool]] = []
    acc_start: int | None = None
    acc_end = 0
    for s_start, s_end in sents:
        if acc_start is None:
            acc_start = s_start
        acc_end = s_end
        trimmed = _trim_span(text, acc_start, acc_end)
        if trimmed and (trimmed[1] - trimmed[0]) >= _UNNUMBERED_TARGET_CHARS:
            raw_spans.append((trimmed[0], trimmed[1], _first_line_title(text[trimmed[0] : trimmed[1]]), False))
            acc_start = None
    if acc_start is not None:
        trimmed = _trim_span(text, acc_start, acc_end)
        if trimmed:
            raw_spans.append((trimmed[0], trimmed[1], _first_line_title(text[trimmed[0] : trimmed[1]]), False))
    return raw_spans


def _split_long_span(
    text: str, start: int, end: int, title: str | None, is_preamble: bool
) -> list[tuple[int, int, str | None, bool]]:
    if (end - start) <= _MAX_CLAUSE_CHARS:
        return [(start, end, title, is_preamble)]

    sents = _sentence_spans(text, start, end)
    pieces: list[tuple[int, int]] = []
    cur_start: int | None = None
    cur_end = start
    for s_start, s_end in sents:
        if cur_start is None:
            if (s_end - s_start) > _MAX_CLAUSE_CHARS:
                pos = s_start
                while pos < s_end:
                    pieces.append((pos, min(pos + _MAX_CLAUSE_CHARS, s_end)))
                    pos += _MAX_CLAUSE_CHARS
                continue
            cur_start = s_start
            cur_end = s_end
        elif (s_end - cur_start) <= _MAX_CLAUSE_CHARS:
            cur_end = s_end
        else:
            pieces.append((cur_start, cur_end))
            if (s_end - s_start) > _MAX_CLAUSE_CHARS:
                pos = s_start
                while pos < s_end:
                    pieces.append((pos, min(pos + _MAX_CLAUSE_CHARS, s_end)))
                    pos += _MAX_CLAUSE_CHARS
                cur_start = None
            else:
                cur_start = s_start
                cur_end = s_end
    if cur_start is not None:
        pieces.append((cur_start, cur_end))

    out: list[tuple[int, int, str | None, bool]] = []
    for idx, (p_start, p_end) in enumerate(pieces):
        trimmed = _trim_span(text, p_start, p_end)
        if not trimmed:
            continue
        p_title = title if idx == 0 else (f"{title}（续）" if title else "（续）")
        out.append((trimmed[0], trimmed[1], p_title, is_preamble and idx == 0))
    return out


def split_clauses(normalized_text: str) -> list[Clause]:
    """按四级中文条款标题切分规范化合同文本，保留原文精确字符偏移量。"""
    if not normalized_text or not normalized_text.strip():
        return []

    chosen_matches: list[re.Match[str]] = []
    for pattern in _HEADING_LEVELS:
        matches = list(pattern.finditer(normalized_text))
        if len(matches) >= 3:
            chosen_matches = matches
            break

    raw_spans: list[tuple[int, int, str | None, bool]] = []
    if chosen_matches:
        first_start = chosen_matches[0].start()
        if first_start > 0:
            trimmed = _trim_span(normalized_text, 0, first_start)
            if trimmed:
                raw_spans.append((trimmed[0], trimmed[1], "合同首部", True))
        for idx, m in enumerate(chosen_matches):
            seg_start = m.start()
            seg_end = (
                chosen_matches[idx + 1].start()
                if idx + 1 < len(chosen_matches)
                else len(normalized_text)
            )
            trimmed = _trim_span(normalized_text, seg_start, seg_end)
            if trimmed:
                slice_text = normalized_text[trimmed[0] : trimmed[1]]
                raw_spans.append((trimmed[0], trimmed[1], _first_line_title(slice_text), False))
    else:
        raw_spans = _split_unnumbered(normalized_text)

    expanded: list[tuple[int, int, str | None, bool]] = []
    for s, e, title, is_pre in raw_spans:
        expanded.extend(_split_long_span(normalized_text, s, e, title, is_pre))

    # 合并过短（< 8 字）条款：优先并入下一条，若已是最后一条则并入上一条
    merged: list[tuple[int, int, str | None, bool]] = []
    idx = 0
    while idx < len(expanded):
        s, e, title, is_pre = expanded[idx]
        if (e - s) < _MIN_CLAUSE_CHARS:
            if idx + 1 < len(expanded):
                _ns, ne, ntitle, _ = expanded[idx + 1]
                expanded[idx + 1] = (s, ne, title or ntitle, is_pre)
                idx += 1
                continue
            if merged:
                ps, _pe, ptitle, ppre = merged[-1]
                merged[-1] = (ps, e, ptitle, ppre)
                idx += 1
                continue
        merged.append((s, e, title, is_pre))
        idx += 1

    clauses: list[Clause] = []
    next_num = 1
    for s, e, title, is_pre in merged:
        if is_pre and not clauses:
            cid = "c000"
            c_idx = 0
        else:
            cid = f"c{next_num:03d}"
            c_idx = next_num
            next_num += 1
        clauses.append(
            Clause(
                clause_id=cid,
                index=c_idx,
                title=title,
                text=normalized_text[s:e],
                start=s,
                end=e,
            )
        )
    return clauses
