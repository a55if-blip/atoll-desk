from __future__ import annotations
from datetime import datetime, timezone
import json, re, urllib.parse, urllib.request
from pathlib import Path

BRIDGE = "http://127.0.0.1:8787"
OUT_JSON = Path.home() / "Downloads" / "lead_interception_report.json"

READINESS_SIGNALS = {
    "proforma|invoice|payment link|pay|card|bml|deposit": 30,
    "confirm|book|hold|passport|flight details": 25,
    "202[67]-\\d{2}-\\d{2}|jan|feb|mar|apr|may|dec|nights": 15,
    "villa|pool|overwater|beach|all inclusive|half board|full board": 15,
    "available|availability|last unit|rate|quote|price": 10,
}

DISTRACTION_SIGNALS = {
    "OTA_PRICE_SHOPPING": r"booking\.com|expedia|agoda|cheaper|discount|better rate|other agent",
    "GROUP_DECISION_DELAY": r"check with|ask my|friends|partner|wife|husband|family|others",
    "LOGISTICS_OR_POLICY_FRICTION": r"seaplane|transfer|cutoff|cancellation|refundable|deposit|100%",
}

COUNTRY_SEND_WINDOWS = {
    "united kingdom": "09:00–11:30 & 18:00–20:30 GMT (UK)",
    "uk": "09:00–11:30 & 18:00–20:30 GMT (UK)",
    "australia": "09:00–11:30 & 18:30–20:30 AEDT (AU)",
    "india": "10:00–12:30 & 19:00–21:30 IST (IN)",
    "united arab emirates": "10:00–13:00 & 19:00–22:00 GST (UAE)",
    "uae": "10:00–13:00 & 19:00–22:00 GST (UAE)",
    "germany": "09:00–12:00 & 18:00–20:30 CET (DE)",
    "italy": "09:30–12:30 & 18:00–21:00 CET (IT)",
    "france": "09:30–12:30 & 18:00–20:30 CET (FR)",
    "russia": "10:00–13:00 & 18:30–21:30 MSK (RU)",
    "united states": "09:00–12:00 & 17:30–20:00 EST/PST (US)",
}

CONSUMER_DOMAINS = {"gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com", "icloud.com", "me.com", "mail.ru", "web.de"}

def get_json(path: str):
    with urllib.request.urlopen(f"{BRIDGE}{path}", timeout=10) as r:
        return json.loads(r.read().decode("utf-8"))

def get_messages(jid: str) -> list[dict]:
    data = get_json(f"/messages?jid={urllib.parse.quote(jid)}")
    return data if isinstance(data, list) else (data.get("messages") or data.get("items") or [])

def score_inbox(limit_chats: int = 40) -> list[dict]:
    chats = [c for c in get_json("/chats").get("chats", []) if not c.get("isGroup")]
    ranked = []
    for c in chats[:limit_chats]:
        try:
            msgs = get_messages(c["id"])
        except Exception:
            continue
        if not msgs:
            continue
        all_txt = "\n".join(str(m.get("text") or m.get("body") or "") for m in msgs)
        guest_txt = "\n".join(str(m.get("text") or m.get("body") or "") for m in msgs if not m.get("fromMe"))
        if not guest_txt.strip():
            continue

        score = 5
        matched_signals = []
        for pat, pts in READINESS_SIGNALS.items():
            if re.search(pat, all_txt, re.I):
                score += pts
                matched_signals.append(pat.split("|")[0])
        if not msgs[-1].get("fromMe"):
            score += 15  # Guest sent the last message -> waiting on us!

        distractions = [k for k, pat in DISTRACTION_SIGNALS.items() if re.search(pat, guest_txt, re.I)]
        email_m = re.search(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})", all_txt)
        osint_domain = email_m.group(1).lower() if email_m else None
        domain_type = "Consumer" if (not osint_domain or osint_domain in CONSUMER_DOMAINS) else f"Corporate ({osint_domain})"

        score = min(score, 100)
        tier = "HOT (Intercept <15m)" if score >= 75 else ("WARM (Intercept 2-4h)" if score >= 45 else "COOL (Nurture 24-48h)")
        ranked.append({
            "name": c.get("name") or c["id"],
            "jid": c["id"],
            "score": score,
            "tier": tier,
            "waiting_on_us": not bool(msgs[-1].get("fromMe")),
            "signals": matched_signals,
            "distractions": distractions,
            "osint_email_profile": domain_type,
            "last_preview": str(c.get("preview") or "")[:100],
        })

    ranked.sort(key=lambda r: (r["score"], r["waiting_on_us"]), reverse=True)
    OUT_JSON.write_text(json.dumps(ranked, indent=2), encoding="utf-8")
    return ranked

if __name__ == "__main__":
    results = score_inbox()
    print(f"Scored {len(results)} direct chats -> saved to {OUT_JSON}")
    for r in results[:10]:
        print(f"[{r['score']:>3}] {r['tier']} | {r['name']} | WaitingOnUs={r['waiting_on_us']} | Distractions={r['distractions']} | {r['osint_email_profile']}")
