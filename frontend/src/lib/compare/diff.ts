import type { ChangeType, ClauseChangeInput } from "../../types/events";

export interface LocalClause {
  id: string;
  headingKey: string | null;
  title: string;
  text: string;
}

export interface DiffToken {
  op: "equal" | "del" | "add";
  text: string;
}

export interface DiffClauseItem {
  change_id: string;
  change_type: ChangeType | "unchanged";
  title: string;
  v1_text: string;
  v2_text: string;
  tokens: DiffToken[];
}

export interface ContractDiffResult {
  items: DiffClauseItem[];
  changes: ClauseChangeInput[];
  stats: {
    modified: number;
    added: number;
    removed: number;
    unchanged: number;
  };
}

const HEADING_LEVELS: RegExp[] = [
  /^\s*(第[一二三四五六七八九十百零〇\d]+条)/gm,
  /^\s*([一二三四五六七八九十]+[、.．])/gm,
  /^\s*(\d+(?:\.\d+)*[、.．\s])/gm,
  /^\s*([（(][一二三四五六七八九十\d]+[)）])/gm,
];

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[\u200b\u200c\u200d\ufeff]/g, "")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function firstLineTitle(text: string): string {
  const first = text.split("\n")[0]?.trim() ?? "";
  return first.slice(0, 32) || "条款内容";
}

function extractHeadingKey(text: string): string | null {
  const m = text.match(/^\s*(第[一二三四五六七八九十百零〇\d]+条|[一二三四五六七八九十]+[、.．]|\d+(?:\.\d+)*[、.．]|[（(][一二三四五六七八九十\d]+[)）])/);
  return m ? m[1].replace(/[、.．\s]/g, "") : null;
}

/**
 * 与后端 splitter.py 对齐的四级中文条款本地切分器。
 */
export function splitLocalClauses(rawText: string): LocalClause[] {
  const text = normalizeText(rawText);
  if (!text) return [];

  let chosen: RegExpMatchArray[] = [];
  for (const re of HEADING_LEVELS) {
    const matches = Array.from(text.matchAll(re));
    if (matches.length >= 3) {
      chosen = matches;
      break;
    }
  }

  const rawBlocks: { text: string; isPre?: boolean }[] = [];
  if (chosen.length > 0) {
    const firstIdx = chosen[0].index ?? 0;
    if (firstIdx > 0) {
      const pre = text.slice(0, firstIdx).trim();
      if (pre) rawBlocks.push({ text: pre, isPre: true });
    }
    for (let i = 0; i < chosen.length; i += 1) {
      const start = chosen[i].index ?? 0;
      const end = i + 1 < chosen.length ? (chosen[i + 1].index ?? text.length) : text.length;
      const slice = text.slice(start, end).trim();
      if (slice) rawBlocks.push({ text: slice });
    }
  } else {
    const parts = text
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const p of parts) {
      rawBlocks.push({ text: p });
    }
  }

  return rawBlocks.map((b, idx) => ({
    id: b.isPre && idx === 0 ? "c000" : `c${String(idx + 1).padStart(3, "0")}`,
    headingKey: b.isPre ? "__preamble__" : extractHeadingKey(b.text),
    title: b.isPre ? "合同首部" : firstLineTitle(b.text),
    text: b.text,
  }));
}

function bigrams(s: string): Set<string> {
  const compact = s.replace(/\s+/g, "");
  const out = new Set<string>();
  if (compact.length < 2) {
    if (compact) out.add(compact);
    return out;
  }
  for (let i = 0; i < compact.length - 1; i += 1) {
    out.add(compact.slice(i, i + 2));
  }
  return out;
}

function similarity(a: LocalClause, b: LocalClause): number {
  const aCompact = a.text.replace(/\s+/g, "");
  const bCompact = b.text.replace(/\s+/g, "");
  if (aCompact === bCompact) return 1.0;

  const bgA = bigrams(aCompact);
  const bgB = bigrams(bCompact);
  if (bgA.size === 0 || bgB.size === 0) return 0;
  let inter = 0;
  for (const item of bgA) {
    if (bgB.has(item)) inter += 1;
  }
  const jaccard = inter / (bgA.size + bgB.size - inter);
  const headingBonus = a.headingKey && b.headingKey && a.headingKey === b.headingKey ? 0.36 : 0;
  return Math.min(0.99, jaccard + headingBonus);
}

function mergeDiffTokens(tokens: DiffToken[]): DiffToken[] {
  const merged: DiffToken[] = [];
  for (const t of tokens) {
    if (!t.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.op === t.op) {
      prev.text += t.text;
    } else {
      merged.push({ op: t.op, text: t.text });
    }
  }
  return merged;
}

/**
 * 计算字符级（超长文本降级为按标点短语分块）LCS Diff 片段。
 */
export function diffInline(v1: string, v2: string): DiffToken[] {
  if (v1 === v2) return v1 ? [{ op: "equal", text: v1 }] : [];
  if (!v1) return v2 ? [{ op: "add", text: v2 }] : [];
  if (!v2) return v1 ? [{ op: "del", text: v1 }] : [];

  const splitUnits = (s: string): string[] => {
    if (s.length <= 260) {
      return Array.from(s);
    }
    return s.split(/([，。；：、\n])/).filter(Boolean);
  };

  const a = splitUnits(v1);
  const b = splitUnits(v2);
  const m = a.length;
  const n = b.length;

  // 若分块后仍偏大则退化为首尾公共前缀/后缀快速高亮，保证 UI 零卡顿
  if (m * n > 90000) {
    let pre = 0;
    while (pre < m && pre < n && a[pre] === b[pre]) pre += 1;
    let suf = 0;
    while (suf < m - pre && suf < n - pre && a[m - 1 - suf] === b[n - 1 - suf]) suf += 1;
    return mergeDiffTokens([
      { op: "equal", text: a.slice(0, pre).join("") },
      { op: "del", text: a.slice(pre, m - suf).join("") },
      { op: "add", text: b.slice(pre, n - suf).join("") },
      { op: "equal", text: a.slice(m - suf).join("") },
    ]);
  }

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ op: "equal", text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ op: "del", text: a[i] });
      i += 1;
    } else {
      out.push({ op: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ op: "del", text: a[i] });
    i += 1;
  }
  while (j < n) {
    out.push({ op: "add", text: b[j] });
    j += 1;
  }
  return mergeDiffTokens(out);
}

/**
 * 保序对齐 V1 与 V2 合同条款，输出变更统计、增量复审入参列表及字符级 Diff。
 */
export function diffContracts(v1Text: string, v2Text: string): ContractDiffResult {
  const c1 = splitLocalClauses(v1Text);
  const c2 = splitLocalClauses(v2Text);
  const m = c1.length;
  const n = c2.length;

  // 加权保序对齐 DP，防止中间增删条款造成后续整体错位
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  const choice: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0)); // 1=pair, 2=skip1, 3=skip2

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      const sim = similarity(c1[i], c2[j]);
      let best = dp[i + 1][j];
      let act = 2;
      if (dp[i][j + 1] > best) {
        best = dp[i][j + 1];
        act = 3;
      }
      if (sim >= 0.35 && dp[i + 1][j + 1] + sim > best) {
        best = dp[i + 1][j + 1] + sim;
        act = 1;
      }
      dp[i][j] = best;
      choice[i][j] = act;
    }
  }

  const items: DiffClauseItem[] = [];
  const changes: ClauseChangeInput[] = [];
  const stats = { modified: 0, added: 0, removed: 0, unchanged: 0 };
  let seq = 0;

  const pushRemoved = (a: LocalClause) => {
    seq += 1;
    const cid = `chg_${String(seq).padStart(3, "0")}`;
    stats.removed += 1;
    items.push({
      change_id: cid,
      change_type: "removed",
      title: a.title,
      v1_text: a.text,
      v2_text: "",
      tokens: [{ op: "del", text: a.text }],
    });
    changes.push({ change_id: cid, change_type: "removed", v1_text: a.text, v2_text: "" });
  };

  const pushAdded = (b: LocalClause) => {
    seq += 1;
    const cid = `chg_${String(seq).padStart(3, "0")}`;
    stats.added += 1;
    items.push({
      change_id: cid,
      change_type: "added",
      title: b.title,
      v1_text: "",
      v2_text: b.text,
      tokens: [{ op: "add", text: b.text }],
    });
    changes.push({ change_id: cid, change_type: "added", v1_text: "", v2_text: b.text });
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const act = choice[i][j];
    if (act === 1) {
      const a = c1[i];
      const b = c2[j];
      const same = a.text.replace(/\s+/g, "") === b.text.replace(/\s+/g, "");
      if (same) {
        stats.unchanged += 1;
        items.push({
          change_id: `eq_${b.id}_${i}`,
          change_type: "unchanged",
          title: b.title,
          v1_text: a.text,
          v2_text: b.text,
          tokens: [{ op: "equal", text: b.text }],
        });
      } else {
        seq += 1;
        const cid = `chg_${String(seq).padStart(3, "0")}`;
        stats.modified += 1;
        items.push({
          change_id: cid,
          change_type: "modified",
          title: b.title,
          v1_text: a.text,
          v2_text: b.text,
          tokens: diffInline(a.text, b.text),
        });
        changes.push({ change_id: cid, change_type: "modified", v1_text: a.text, v2_text: b.text });
      }
      i += 1;
      j += 1;
    } else if (act === 2) {
      pushRemoved(c1[i]);
      i += 1;
    } else {
      pushAdded(c2[j]);
      j += 1;
    }
  }
  while (i < m) {
    pushRemoved(c1[i]);
    i += 1;
  }
  while (j < n) {
    pushAdded(c2[j]);
    j += 1;
  }

  return { items, changes, stats };
}