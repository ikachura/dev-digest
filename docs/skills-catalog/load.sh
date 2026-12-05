#!/usr/bin/env bash
# Loads the skills catalog (docs/skills-catalog/*.md) into a running DevDigest API
# and links them to the seeded reviewer agents. Idempotent: a skill whose name already
# exists is skipped, and agent links are only set for skills created by this run's
# catalog (existing links to other skills are kept).
#
#   ./docs/skills-catalog/load.sh                 # API at http://localhost:3001
#   API=http://localhost:3101 ./docs/skills-catalog/load.sh
#
# Imported skills go through POST /skills/import/preview (the same parser the UI's
# Import uses) and are saved with source=imported_url. Nothing in the files is executed.
set -euo pipefail
cd "$(dirname "$0")"
API="${API:-http://localhost:3001}" exec python3 -I - <<'PY'
import base64, json, os, re, sys, urllib.request, urllib.error

API = os.environ["API"].rstrip("/")

def call(method, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"content-type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path} -> {e.code}: {e.read().decode()[:300]}")

def parse(name):
    text = open(f"{name}.md", encoding="utf-8").read()
    m = re.match(r"---\n(.*?)\n---\n(.*)", text, re.S)
    meta = {}
    for line in m.group(1).splitlines():
        k, v = line.split(":", 1)
        v = v.strip()
        meta[k.strip()] = json.loads(v) if v.startswith('"') else v
    return text, meta, m.group(2).strip() + "\n"

# name -> (how, enabled)
CATALOG = {
    "pr-quality-rubric":   ("manual", True),
    "no-then-chains":      ("manual", True),
    "test-coverage-nudge": ("manual", True),
    "secret-leakage-gate": ("import", True),
    "lethal-trifecta":     ("import", True),
    "phantom-api-gate":    ("import", False),
    # Wave 2 — knowledge the base prompts lack (repo rules, browser-side performance).
    "shared-contract-sync": ("manual", True),
    "layer-boundaries":     ("manual", True),
    "frontend-render-cost": ("manual", True),
}
LINKS = {
    # Security-only: general skills (rubric, style, tests) dilute the OWASP focus.
    "Security Reviewer": ["secret-leakage-gate", "lethal-trifecta"],
    "General Reviewer":  ["pr-quality-rubric", "no-then-chains",
                          "phantom-api-gate", "shared-contract-sync", "layer-boundaries"],
    # The backend prompt already covers N+1 / indexes / limits; the skill adds the browser.
    "Performance Reviewer": ["frontend-render-cost"],
}

def rubric_versions(body):
    """v1..v5 of pr-quality-rubric, so the Versions tab has a real history."""
    head, rest = body.split("## Correctness", 1)
    sections = dict(re.findall(r"## (.+?)\n(.*?)(?=\n## |\Z)", "## Correctness" + rest, re.S))
    sec = lambda t: f"## {t}\n{sections[t].strip()}\n"
    old_correctness = "## Correctness\n- Does the code work?\n- Any obvious bugs?\n"
    v1 = head + old_correctness
    v2 = v1 + "\n" + sec("Security")
    v3 = head + sec("Correctness") + "\n" + sec("Security")
    v4 = v3 + "\n" + sec("Tests")
    return [v1, v2, v3, v4, body]

existing = {s["name"]: s for s in call("GET", "/skills")}
ids = {n: s["id"] for n, s in existing.items()}

for name, (how, enabled) in CATALOG.items():
    if name in existing:
        print(f"skip    {name} (exists)")
        continue
    text, meta, body = parse(name)
    if how == "import":
        p = call("POST", "/skills/import/preview", {
            "filename": f"{name}.md",
            "content_base64": base64.b64encode(text.encode()).decode(),
        })
        payload = {k: p[k] for k in ("name", "description", "type", "body")}
        payload |= {"enabled": enabled, "source": "imported_url"}
        s = call("POST", "/skills", payload)
        print(f"import  {name} (enabled={enabled})")
    else:
        versions = rubric_versions(body) if name == "pr-quality-rubric" else [body]
        s = call("POST", "/skills", {"name": name, "description": meta["description"],
                                     "type": meta["type"], "body": versions[0],
                                     "enabled": enabled, "source": "manual"})
        for v in versions[1:]:
            s = call("PUT", f"/skills/{s['id']}", {"body": v})
        print(f"create  {name} (v{len(versions)})")
    ids[name] = s["id"]

agents = {a["name"]: a["id"] for a in call("GET", "/agents")}
for agent, names in LINKS.items():
    if agent not in agents:
        print(f"skip    links for {agent} (agent not found)")
        continue
    aid = agents[agent]
    current = [l["skill_id"] if isinstance(l, dict) and "skill_id" in l else l["id"]
               for l in (call("GET", f"/agents/{aid}/skills") or [])]
    wanted = current + [ids[n] for n in names if ids[n] not in current]
    if wanted == current:
        print(f"skip    links for {agent} (already linked)")
        continue
    call("POST", f"/agents/{aid}/skills", {"skill_ids": wanted})
    print(f"link    {agent}: {', '.join(names)}")
PY
