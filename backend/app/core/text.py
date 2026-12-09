import re

_CN_DIGITS = {
    "零": 0,
    "〇": 0,
    "一": 1,
    "二": 2,
    "两": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
}
_CN_UNITS = {"十": 10, "百": 100, "千": 1000}

_LAW_ALIASES: dict[str, str] = {
    "中华人民共和国民法典": "civil_code",
    "民法典": "civil_code",
    "最高人民法院关于适用中华人民共和国民法典合同编通则若干问题的解释": "civil_code_contract_interp",
    "最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释": "civil_code_contract_interp",
    "最高人民法院关于适用〈中华人民共和国民法典〉合同编通则若干问题的解释": "civil_code_contract_interp",
    "民法典合同编通则解释": "civil_code_contract_interp",
    "合同编通则解释": "civil_code_contract_interp",
    "中华人民共和国劳动合同法": "labor_contract_law",
    "劳动合同法": "labor_contract_law",
    "最高人民法院关于审理劳动争议案件适用法律问题的解释(一)": "labor_dispute_interp_1",
    "最高人民法院关于审理劳动争议案件适用法律问题的解释（一）": "labor_dispute_interp_1",
    "劳动争议解释(一)": "labor_dispute_interp_1",
    "劳动争议解释（一）": "labor_dispute_interp_1",
    "劳动争议司法解释(一)": "labor_dispute_interp_1",
    "劳动争议司法解释（一）": "labor_dispute_interp_1",
    "中华人民共和国社会保险法": "social_insurance_law",
    "社会保险法": "social_insurance_law",
    "住房租赁条例": "housing_rental_regulation",
    "商品房屋租赁管理办法": "commodity_housing_rental_measures",
    "关于贯彻执行中华人民共和国劳动法若干问题的意见": "labor_law_opinions",
    "关于贯彻执行《中华人民共和国劳动法》若干问题的意见": "labor_law_opinions",
    "关于贯彻执行〈中华人民共和国劳动法〉若干问题的意见": "labor_law_opinions",
    "劳动法若干问题的意见": "labor_law_opinions",
    "劳动法意见": "labor_law_opinions",
    "职业学校学生实习管理规定": "vocational_internship_rules",
}

_QUOTE_MAP = {
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "＂": '"',
    "＇": "'",
    "（": "(",
    "）": ")",
    "，": ",",
    "。": ".",
    "：": ":",
    "；": ";",
    "！": "!",
    "？": "?",
}


def parse_article_num(s: str) -> int:
    """将“第五百八十五条”“第585条”“65”等条号字符串解析为整数。"""
    cleaned = s.strip().removeprefix("第").removesuffix("条").strip()
    if not cleaned:
        raise ValueError(f"无法解析空条号: {s!r}")

    if cleaned.isdigit():
        return int(cleaned)

    total = 0
    current = 0
    for ch in cleaned:
        if ch in _CN_DIGITS:
            current = _CN_DIGITS[ch]
        elif ch in _CN_UNITS:
            unit = _CN_UNITS[ch]
            if current == 0 and unit == 10:
                current = 1
            total += current * unit
            current = 0
        else:
            raise ValueError(f"无法解析条号字符 {ch!r}: {s!r}")
    total += current
    if total <= 0:
        raise ValueError(f"条号数值必须为正整数: {s!r}")
    return total


def normalize_law_name(name: str) -> str | None:
    """将法规名称或常见简称映射为标准 law_key。"""
    key = re.sub(r"[\s《》〈〉<>「」『』\"']", "", name)
    key = key.replace("（", "(").replace("）", ")")
    if key in _LAW_ALIASES:
        return _LAW_ALIASES[key]
    # 尝试保留书名号形式以外的直接匹配
    stripped = name.strip().strip("《》〈〉")
    return _LAW_ALIASES.get(stripped)


def normalize_text(text: str) -> str:
    """规范化合同文本换行与不可见空白字符，保持全角/半角原貌不变。"""
    out = text.replace("\r\n", "\n").replace("\r", "\n")
    out = re.sub(r"[\u200b\u200c\u200d\ufeff]", "", out)
    out = out.replace("\u00a0", " ")
    out = "\n".join(line.rstrip(" \t") for line in out.split("\n"))
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out


def _normalize_char_for_match(ch: str) -> str:
    if ch in _QUOTE_MAP:
        return _QUOTE_MAP[ch]
    code = ord(ch)
    if 0xFF01 <= code <= 0xFF5E:
        return chr(code - 0xFEE0)
    if ch == "\u3000":
        return " "
    return ch


def find_quote_span(haystack: str, quote: str) -> tuple[int, int] | None:
    """在原文中查找引用片段的起止下标，忽略空白与全半角/引号差异。"""
    if not quote or not quote.strip():
        return None

    norm_hay_chars: list[str] = []
    orig_indices: list[int] = []
    for idx, ch in enumerate(haystack):
        if ch.isspace():
            continue
        norm_ch = _normalize_char_for_match(ch)
        if not norm_ch.isspace():
            norm_hay_chars.append(norm_ch)
            orig_indices.append(idx)

    norm_quote = "".join(
        _normalize_char_for_match(ch) for ch in quote if not ch.isspace()
    )
    if not norm_quote:
        return None

    norm_hay = "".join(norm_hay_chars)
    pos = norm_hay.find(norm_quote)
    if pos == -1:
        return None

    start = orig_indices[pos]
    end = orig_indices[pos + len(norm_quote) - 1] + 1
    return (start, end)
