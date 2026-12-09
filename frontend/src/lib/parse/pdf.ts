import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { compressImage } from "./image";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export interface PdfTextItemLike {
  str: string;
  hasEOL?: boolean;
}

export interface ParsedPdfResult {
  text: string;
  scannedPages: number[];
  pageCount: number;
}

/**
 * 将单页 PDF 文本片段按行尾标记拼接为规范段落文本。
 */
export function joinPdfTextItems(items: PdfTextItemLike[]): string {
  let out = "";
  for (const item of items) {
    out += item.str;
    if (item.hasEOL) {
      out += "\n";
    }
  }
  return out.trim();
}

/**
 * 在浏览器本地解析 PDF 文本，自动识别非空白字符少于 20 的扫描页（1-based 页码）。
 */
export async function parsePdf(file: File): Promise<ParsedPdfResult> {
  const buffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pageCount = doc.numPages;
  const pageTexts: string[] = [];
  const scannedPages: number[] = [];

  try {
    for (let pageNo = 1; pageNo <= pageCount; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      const content = await page.getTextContent();
      const items: PdfTextItemLike[] = [];
      for (const it of content.items) {
        if ("str" in it && typeof it.str === "string") {
          items.push({ str: it.str, hasEOL: Boolean(it.hasEOL) });
        }
      }
      const pageText = joinPdfTextItems(items);
      const nonWhitespaceCount = pageText.replace(/\s+/g, "").length;
      if (nonWhitespaceCount < 20) {
        scannedPages.push(pageNo);
      }
      if (pageText) {
        pageTexts.push(pageText);
      }
    }
  } finally {
    await doc.cleanup();
  }

  return {
    text: pageTexts.join("\n\n"),
    scannedPages,
    pageCount,
  };
}

/**
 * 将指定扫描页渲染为压缩 JPEG 图片 Blob（单次最多渲染 5 页，供后续可选视觉解析）。
 */
export async function renderPdfPagesToJpeg(
  file: File,
  pages: number[],
): Promise<Blob[]> {
  const targetPages = pages.slice(0, 5);
  if (targetPages.length === 0) {
    return [];
  }

  const buffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
  const blobs: Blob[] = [];

  try {
    for (const pageNo of targetPages) {
      if (pageNo < 1 || pageNo > doc.numPages) {
        continue;
      }
      const page = await doc.getPage(pageNo);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("浏览器 Canvas 2D 上下文不可用");
      }
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("PDF 页面导出图片失败"))),
          "image/jpeg",
          0.9,
        );
      });
      blobs.push(await compressImage(rawBlob));
    }
  } finally {
    await doc.cleanup();
  }

  return blobs;
}
