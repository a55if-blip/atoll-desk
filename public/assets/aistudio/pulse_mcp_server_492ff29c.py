from __future__ import annotations
import json, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path

BRIDGE = "http://127.0.0.1:8787"
PULSE_BRIDGE_DIR = "/Users/asifm/Documents/Craft Anything/whatsapp-2-26-46-21-copy/bridge"

def get_json(path: str) -> dict | list:
    with urllib.request.urlopen(f"{BRIDGE}{path}", timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))

def heal_bridge() -> dict:
    try:
        st = get_json("/status")
        return {"ok": True, "restarted": False, "status": st}
    except Exception:
        subprocess.Popen(["node", "server.mjs"], cwd=PULSE_BRIDGE_DIR, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(3)
        try:
            return {"ok": True, "restarted": True, "status": get_json("/status")}
        except Exception as e:
            return {"ok": False, "restarted": True, "error": str(e)}

def build_contact_map() -> dict[str, dict]:
    raw = get_json("/contacts")
    items = raw if isinstance(raw, list) else (raw.get("contacts") or list(raw.values())[0] if isinstance(raw, dict) and raw else [])
    cmap = {}
    for c in items:
        if not isinstance(c, dict): continue
        info = {"name": c.get("name") or c.get("notify") or c.get("verifiedName") or "", "phone": c.get("phone") or c.get("phoneNumber") or ""}
        for k in (c.get("id"), c.get("jid"), c.get("lid")):
            if k:
                cmap[str(k)] = info
                cmap[str(k).split("@")[0]] = info
    return cmap

def resolve_direct_chats() -> list[dict]:
    cmap = build_contact_map()
    chats = [c for c in get_json("/chats").get("chats", []) if not c.get("isGroup")]
    resolved = []
    for c in chats[:30]:
        jid = str(c.get("id") or "")
        bare = jid.split("@")[0]
        hit = cmap.get(jid) or cmap.get(bare) or {}
        name = hit.get("name") or c.get("name") or ""
        phone = hit.get("phone") or (f"+{bare}" if jid.endswith("@s.whatsapp.net") else "")
        if name == bare or not name:
            name = "Unresolved Contact (needs QR sync)"
        resolved.append({"jid": jid, "name": name, "mobile": phone or "Unresolved @lid", "preview": str(c.get("preview") or "")[:70]})
    return resolved

if __name__ == "__main__":
    if "--check" in sys.argv:
        print("Health:", json.dumps(heal_bridge(), indent=2))
        rows = resolve_direct_chats()
        print(f"Resolved {len(rows)} direct chats:")
        for r in rows[:12]:
            print(f" - {r['name']} | {r['mobile']} | {r['preview']}")
    else:
        # Minimal stdio MCP JSON-RPC loop
        for line in sys.stdin:
            req = json.loads(line)
            mid, method = req.get("id"), req.get("method")
            if method == "initialize":
                res = {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "pulse-self-healer", "version": "1.0.0"}}
            elif method == "tools/list":
                res = {"tools": [
                    {"name": "pulse_health_and_heal", "description": "Check/restart Pulse bridge on 127.0.0.1:8787", "inputSchema": {"type": "object", "properties": {}}},
                    {"name": "resolve_contacts_and_leads", "description": "Resolve @lid IDs to saved contact names and mobile numbers", "inputSchema": {"type": "object", "properties": {}}},
                ]}
            elif method == "tools/call":
                tname = req.get("params", {}).get("name")
                data = heal_bridge() if tname == "pulse_health_and_heal" else resolve_direct_chats()
                res = {"content": [{"type": "text", "text": json.dumps(data, indent=2)}]}
            else:
                res = {}
            if mid is not None:
                print(json.dumps({"jsonrpc": "2.0", "id": mid, "result": res}), flush=True)
