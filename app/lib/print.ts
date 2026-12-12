import { Platform } from "react-native";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Print a plain-text receipt in a small 80mm-wide window (web only).
 * Returns false when printing is not possible (native, or pop-up blocked).
 */
export function printReceiptText(title: string, body: string): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  const w = window.open("", "_blank", "width=380,height=640");
  if (!w) return false;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  body { font: 13px/1.45 ui-monospace, Menlo, Consolas, monospace; margin: 0; padding: 8px; color: #111; }
  pre { white-space: pre-wrap; margin: 0; }
  .end { margin-top: 12px; text-align: center; font-size: 11px; color: #555; }
</style></head><body><pre>${esc(body)}</pre><div class="end">Thank you · CafeQred</div>
<script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`);
  w.document.close();
  return true;
}
