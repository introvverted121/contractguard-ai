import { useState, type ReactNode } from "react";
import { ApiError, parseVision } from "../lib/api/client";
import type { ByokConfig } from "../lib/byok/store";
import { parseDocx } from "../lib/parse/docx";
import { compressImage } from "../lib/parse/image";
import { parsePdf, renderPdfPagesToJpeg } from "../lib/parse/pdf";
import { FileTextIcon, UploadIcon } from "./Icons";

interface InputPanelProps {
  byokConfig: ByokConfig | null;
  onOpenByok: () => void;
  onTextReady: (text: string) => void;
  sampleGallery?: ReactNode;
}

type InputTab = "paste" | "document" | "image";

export function InputPanel({
  byokConfig,
  onOpenByok,
  onTextReady,
  sampleGallery,
}: InputPanelProps) {
  const [tab, setTab] = useState<InputTab>("paste");
  const [pastedText, setPastedText] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [pendingPdfFile, setPendingPdfFile] = useState<File | null>(null);
  const [scannedPages, setScannedPages] = useState<number[]>([]);
  const [extractedPdfText, setExtractedPdfText] = useState("");

  const hasVision = Boolean(byokConfig?.vision?.model?.trim());

  const handlePasteSubmit = () => {
    setErrorMsg(null);
    if (!pastedText.trim()) {
      setErrorMsg("请先粘贴需要审查的合同文本。");
      return;
    }
    onTextReady(pastedText);
  };

  const processDocumentFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setPendingPdfFile(null);
    setScannedPages([]);
    setExtractedPdfText("");
    setBusy(true);

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".docx")) {
        setStatusMsg("正在浏览器本地提取 DOCX 文本（文件不离开设备）...");
        const text = await parseDocx(file);
        if (!text.trim()) {
          setErrorMsg("未在 DOCX 文档中检测到可读文字，请确认文件内容。");
          return;
        }
        onTextReady(text);
      } else if (lower.endsWith(".pdf")) {
        setStatusMsg("正在浏览器本地解析 PDF 文本（文件不离开设备）...");
        const parsed = await parsePdf(file);
        if (parsed.scannedPages.length === 0) {
          if (!parsed.text.trim()) {
            setErrorMsg("未能从该 PDF 中提取到文本，请确认是否损坏。");
            return;
          }
          onTextReady(parsed.text);
        } else {
          setPendingPdfFile(file);
          setScannedPages(parsed.scannedPages);
          setExtractedPdfText(parsed.text);
          setStatusMsg(
            `已解析 ${parsed.pageCount} 页 PDF，其中检测到 ${parsed.scannedPages.length} 页扫描件（第 ${parsed.scannedPages.slice(0, 8).join("、")} 页）。`,
          );
        }
      } else {
        setErrorMsg("请上传 .pdf 或 .docx 格式文件；如果是拍照图片，请切换至「合同拍照/扫图」。");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "本地解析文档失败。");
    } finally {
      setBusy(false);
    }
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await processDocumentFile(file);
  };

  const handleScanPdfWithVision = async () => {
    if (!pendingPdfFile || scannedPages.length === 0) return;
    if (!byokConfig || !hasVision) {
      onOpenByok();
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg("正在本地渲染扫描页图像并调用您配置的视觉模型逐字识别（不落盘）...");
    try {
      const blobs = await renderPdfPagesToJpeg(pendingPdfFile, scannedPages);
      const { text } = await parseVision(blobs, byokConfig);
      const merged = [extractedPdfText.trim(), text.trim()].filter(Boolean).join("\n\n");
      onTextReady(merged);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "视觉识别失败。",
      );
    } finally {
      setBusy(false);
    }
  };

  const processImageFiles = async (fileList: File[]) => {
    if (fileList.length === 0) return;
    if (!byokConfig || !hasVision) {
      onOpenByok();
      return;
    }
    if (fileList.length > 5) {
      setErrorMsg("单次最多支持上传 5 张合同照片或扫描图。");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg("正在浏览器压缩图片并无状态调用您配置的视觉模型逐字转录...");
    try {
      const compressed = await Promise.all(fileList.map((f) => compressImage(f)));
      const { text } = await parseVision(compressed, byokConfig);
      if (!text.trim()) {
        setErrorMsg("视觉模型未识别出合同文字，请更换更清晰的照片重试。");
        return;
      }
      onTextReady(text);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "图片识别请求失败。",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = "";
    await processImageFiles(fileList);
  };

  return (
    <div className="space-y-6">
      {sampleGallery}

      <section
        id="contract-import"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 rounded-lg bg-slate-900 p-2 text-white">
              <FileTextIcon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
                导入您的合同（本地隐私脱敏优先）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                电子文档全程在浏览器内存解析；所有文本发出前都会经过本地 PII 打码确认台。
              </p>
            </div>
          </div>
          <div role="tablist" className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-medium">
            {(
              [
                ["paste", "粘贴文本"],
                ["document", "上传 PDF / DOCX"],
                ["image", "合同拍照 / 扫图"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => {
                  setTab(key);
                  setErrorMsg(null);
                }}
                className={`rounded-md px-3 py-1.5 transition ${
                  tab === key
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          {tab === "paste" && (
            <div className="space-y-3">
              <textarea
                rows={9}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="请将租房合同、正式劳动合同或在校生实习协议全文粘贴到此处..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3.5 text-sm leading-relaxed text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>当前 {pastedText.length.toLocaleString()} / 30,000 字符</span>
                <div className="flex items-center gap-2">
                  {pastedText && (
                    <button
                      type="button"
                      onClick={() => {
                        setPastedText("");
                        setErrorMsg(null);
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      清空文本
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePasteSubmit}
                    className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-slate-800"
                  >
                    下一步：隐私脱敏确认 →
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "document" && (
            <div className="space-y-4">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processDocumentFile(file);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
                  dragActive
                    ? "border-blue-500 bg-blue-50/60"
                    : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/40"
                }`}
              >
                <UploadIcon className="mb-2 h-7 w-7 text-slate-400" />
                <span className="text-sm font-medium text-slate-800">
                  点击或拖拽 PDF / Word (.docx) 合同文件到此处
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  文本型 PDF 与 DOCX 完全在您的浏览器本地读取，原始文件不上传服务端
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  disabled={busy}
                  onChange={handleDocumentUpload}
                  className="hidden"
                />
              </label>

              {scannedPages.length > 0 && pendingPdfFile && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <p className="font-medium">
                    检测到 {scannedPages.length} 页扫描件（无内置可提取文字），可用视觉模型识别（会把这些页面图片发送给你配置的模型；最多前 5 页）
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleScanPdfWithVision}
                      className="rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {hasVision ? "用视觉模型识别扫描页" : "去配置视觉模型（BYOK）"}
                    </button>
                    {extractedPdfText.trim().length > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onTextReady(extractedPdfText)}
                        className="rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
                      >
                        仅使用已提取的纯文本继续
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "image" && (
            <div className="space-y-4">
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
                图片需经您配置的视觉模型提取文字（单次最多 5 张 JPG/PNG/WebP），建议拍照前遮挡身份证号与签字页；提取后的纯文本会先进入本地脱敏确认台。
              </div>
              {!hasVision ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-6 py-8 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    尚未配置视觉模型（Vision Model），图片上传识别已禁用
                  </p>
                  <button
                    type="button"
                    onClick={onOpenByok}
                    className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    打开 BYOK 配置视觉模型
                  </button>
                </div>
              ) : (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const files = Array.from(e.dataTransfer.files ?? []);
                    void processImageFiles(files);
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
                    dragActive
                      ? "border-blue-500 bg-blue-50/60"
                      : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/40"
                  }`}
                >
                  <UploadIcon className="mb-2 h-7 w-7 text-slate-400" />
                  <span className="text-sm font-medium text-slate-800">
                    点击或拖拽合同照片/扫描图到此处（最多 5 张）
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    本地缩放压缩后直接透传给 {byokConfig?.vision?.model}，识别完成立即丢弃图像内存
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    disabled={busy}
                    onChange={handleImagesUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          )}

          {statusMsg && <p className="mt-3 text-xs font-medium text-blue-700">{statusMsg}</p>}
          {errorMsg && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}