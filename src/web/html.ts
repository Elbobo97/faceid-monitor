// Oddiy server tomonida yig'iladigan HTML. Freymvork kerak emas.

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const CSS = `
:root{--bg:#f6f7f9;--card:#fff;--tx:#1d2330;--mut:#667085;--bd:#e4e7ec;--ok:#12805c;--bad:#c4320a;--warn:#b54708;--acc:#1f5fbf}
@media (prefers-color-scheme:dark){:root{--bg:#111418;--card:#1a1f26;--tx:#e6e9ef;--mut:#98a2b3;--bd:#2b323c;--ok:#3ccb8f;--bad:#ff7a59;--warn:#f5b84a;--acc:#6ea8ff}}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--tx)}
header{display:flex;gap:18px;align-items:center;padding:12px 22px;background:var(--card);border-bottom:1px solid var(--bd);flex-wrap:wrap}
header b{font-size:16px;margin-right:12px}header a{color:var(--mut);text-decoration:none;padding:4px 2px}header a.on{color:var(--acc);border-bottom:2px solid var(--acc)}
main{max-width:1200px;margin:0 auto;padding:20px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:18px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:14px}
.card .n{font-size:28px;font-weight:600;font-variant-numeric:tabular-nums}.card .l{color:var(--mut);font-size:13px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--bd);border-radius:10px;overflow:hidden;margin-bottom:20px}
th,td{padding:8px 10px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}th{font-size:12px;color:var(--mut);font-weight:600;text-transform:uppercase;letter-spacing:.03em}
td.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.pill{display:inline-block;padding:1px 9px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid currentColor}
.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}.mut{color:var(--mut)}
h2{font-size:17px;margin:22px 0 10px}form.f{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
input,select,button{font:inherit;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;background:var(--card);color:var(--tx)}
button,.btn{background:var(--acc);color:#fff;border:0;cursor:pointer;text-decoration:none;padding:6px 12px;border-radius:6px}
.small{font-size:13px}
`;

export function page(title: string, active: string, body: string, opts: { refreshSec?: number; org?: string } = {}): string {
  const nav: [string, string][] = [["/", "Qurilmalar"], ["/davomat", "Davomat"], ["/hodisalar", "Hodisalar"]];
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${opts.refreshSec ? `<meta http-equiv="refresh" content="${opts.refreshSec}">` : ""}
<title>${esc(title)} | ${opts.org ? esc(opts.org) + " | " : ""}Face ID nazorati</title><style>${CSS}</style></head><body>
<header><b>${opts.org ? esc(opts.org) + " · " : ""}Face ID nazorati</b>${nav.map(([h, t]) => `<a href="${h}" class="${active === h ? "on" : ""}">${t}</a>`).join("")}</header>
<main>${body}</main></body></html>`;
}
