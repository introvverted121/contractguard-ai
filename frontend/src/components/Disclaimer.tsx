export const DISCLAIMER_TEXT =
  "本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。";

export function Disclaimer() {
  return (
    <footer className="border-t border-slate-200 bg-white px-4 py-3 text-center text-xs text-slate-600">
      <p>{DISCLAIMER_TEXT}</p>
    </footer>
  );
}
