import mammoth from "mammoth";

function tableToMarkdown(table: Element): string {
  const rows = Array.from(table.querySelectorAll("tr"));
  if (rows.length === 0) {
    return "";
  }
  const lines: string[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const cells = Array.from(rows[i].querySelectorAll("th, td")).map((cell) =>
      (cell.textContent ?? "").replace(/\s+/g, " ").trim(),
    );
    if (cells.length === 0) {
      continue;
    }
    lines.push(`| ${cells.join(" | ")} |`);
    if (i === 0) {
      lines.push(`| ${cells.map(() => "---").join(" | ")} |`);
    }
  }
  return lines.join("\n");
}

/**
 * 将 Mammoth 输出的 HTML 转换为保留段落换行与 Markdown 表格的合同纯文本。
 */
export function htmlToContractText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const blocks: string[] = [];

  for (const node of Array.from(doc.body.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent ?? "").trim();
      if (txt) {
        blocks.push(txt);
      }
      continue;
    }
    if (!(node instanceof Element)) {
      continue;
    }
    const tag = node.tagName.toLowerCase();
    if (tag === "table") {
      const md = tableToMarkdown(node);
      if (md) {
        blocks.push(md);
      }
    } else if (tag === "ul" || tag === "ol") {
      const items = Array.from(node.querySelectorAll("li"))
        .map((li) => (li.textContent ?? "").trim())
        .filter(Boolean);
      if (items.length > 0) {
        blocks.push(items.join("\n"));
      }
    } else {
      const txt = (node.textContent ?? "").replace(/\r\n/g, "\n").trim();
      if (txt) {
        blocks.push(txt);
      }
    }
  }

  return blocks.join("\n").trim();
}

/**
 * 在浏览器本地提取 Word (.docx) 文档文本，原始文件不离开本地。
 */
export async function parseDocx(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  return htmlToContractText(result.value);
}
