from http.server import BaseHTTPRequestHandler, HTTPServer
import html, json
from pathlib import Path

REPORT = Path.home() / "Downloads" / "lead_interception_report.json"
OUTBOX = Path.home() / "Downloads" / "msra_drafts_outbox"

def render():
    leads = json.loads(REPORT.read_text()) if REPORT.exists() else []
    drafts = sorted(OUTBOX.glob("draft_*.txt"))[-15:][::-1] if OUTBOX.exists() else []
    l_rows = "".join(
        f"<tr><td><b>{r['score']}</b> ({r['tier']})</td><td>{html.escape(str(r['name']))}</td>"
        f"<td>{'YES' if r['waiting_on_us'] else 'No'}</td><td>{html.escape(', '.join(r['distractions']))}</td>"
        f"<td>{html.escape(r['osint_email_profile'])}</td></tr>" for r in leads[:15]
    )
    d_rows = "".join(f"<pre style='background:#fff;padding:12px;border:1px solid #ddd'>{html.escape(p.read_text())}</pre>" for p in drafts[:8])
    return (f"<!doctype html><html><head><meta charset='utf-8'><meta http-equiv='refresh' content='30'>"
            f"<title>MSRA Control Center</title><style>body{{font-family:system-ui;background:#FAF9F6;padding:24px}}"
            f"table{{width:100%;border-collapse:collapse;background:#fff}}th,td{{padding:8px;border:1px solid #ddd;text-align:left}}"
            f"th{{background:#0F2430;color:#fff}}</style></head><body>"
            f"<h1>MSRA Lead Interception &amp; Drafts</h1>"
            f"<table><tr><th>Score</th><th>Guest</th><th>Waiting</th><th>Distractions</th><th>OSINT</th></tr>{l_rows}</table>"
            f"<h2>Latest Drafts ({len(drafts)})</h2>{d_rows}</body></html>")

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        b = render().encode()
        self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass

print("Control Center: http://127.0.0.1:8790")
HTTPServer(("127.0.0.1", 8790), H).serve_forever()
