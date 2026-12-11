"""Run against a fresh on-disk DB using the real Rust server, with no GitHub writes."""
import base64
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

password = "test-only-password-not-a-credential"
token = "test-only-token-0123456789abcdefABCDEF"
with socket.socket() as listener:
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
base = f"http://127.0.0.1:{port}"
binary = str(Path(sys.argv[1]).resolve())
with tempfile.TemporaryDirectory() as storage:
    env = {**os.environ, "DESK_ADMIN_PASSWORD": password, "DESK_MCP_TOKEN": token,
           "DESK_DB": f"{storage}/desk.sqlite", "DESK_ORIGIN": base,
           "DESK_BIND": f"127.0.0.1:{port}", "DESK_ENGINE_REPO":"philfanzhou/OpenAgent",
           "DESK_CHAT_REPO":"philfanzhou/OpenAgent.Chat"}
    session = None
    def req(path, data=None, *, admin=False, model=False, expected=200, extra=None):
        h = dict(extra or {})
        if data is not None:
            h.update({"Content-Type":"application/json","X-Desk-Request":"1"})
        if admin:
            h["Cookie"] = session
        if model:
            h.update({"Authorization":f"Bearer {token}", "Accept":"application/json, text/event-stream"})
        query = urllib.request.Request(base+path, headers=h, data=json.dumps(data).encode() if data is not None else None)
        try:
            response = urllib.request.urlopen(query, timeout=5)
        except urllib.error.HTTPError as err:
            response = err
        with response:
            body = response.read()
            assert response.code == expected, (path, response.code, body[:300])
            return (json.loads(body) if "application/json" in response.headers.get("Content-Type","") else body), response.headers

    def start():
        global server
        server = subprocess.Popen([binary], env=env)
        for _ in range(100):
            try:
                req("/healthz")
                return
            except urllib.error.URLError:
                assert server.poll() is None
                time.sleep(.05)
        raise RuntimeError("server did not start")

    def stop():
        server.terminate()
        server.wait(timeout=5)

    def rpc(method, params=None, expected=200, notification=False, **kwargs):
        x={"jsonrpc":"2.0","method":method}
        if not notification:
            x["id"]=1
        if params is not None:
            x["params"]=params
        return req("/mcp",x,expected=expected,**kwargs)[0]

    def tool(name,args):
        outcome=rpc("tools/call",{"name":name,"arguments":args},model=True)["result"]
        assert not outcome.get("isError"), outcome
        return json.loads(outcome["content"][0]["text"])

    start()
    try:
        assert req("/api/public")[0] == {"releases":[]}
        req("/api/desk",expected=401)
        req("/mcp",expected=405)
        rpc("tools/list",expected=401)
        rpc("tools/list",model=True,extra={"Origin":"https://another.invalid"},expected=403)
        assert rpc("initialize",{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}},model=True)["result"]["capabilities"]["tools"] is not None
        rpc("notifications/initialized",model=True,notification=True,expected=202)
        tools={x["name"] for x in rpc("tools/list",{},model=True)["result"]["tools"]}
        assert tools=={"get_workbench","create_release","add_release_pr","add_release_issue","upload_test_record"},tools
        res=tool("create_release",{"version":"v0.99.0-rc.1","summary":"smoke fixture"})
        rid=res["id"]
        p=tool("add_release_pr",{"release_id":rid,"url":"https://github.com/philfanzhou/OpenAgent.Chat/pull/9","title":"fixture PR","lane":"included"})
        i=tool("add_release_issue",{"release_id":rid,"url":"https://github.com/philfanzhou/OpenAgent/issues/349","title":"fixture issue","lane":"included","resolved_by":[p["id"]]})
        assert i["repo"]=="engine"
        assert p["repo"]=="chat"
        assert "records" not in tool("get_workbench",{})["releases"][0]
        evidence=b"private test evidence fixture\n"
        e=tool("upload_test_record",{"release_id":rid,"expected_revision":3,"scope":"item","item_id":p["id"],"status":"partial","label":"fixture record","summary":"not full batch","attachments":[{"name":"notes.md","data_base64":base64.b64encode(evidence).decode()}]})
        attachment=e["attachments"][0]["id"]
        req(f"/api/evidence/{attachment}",expected=401)
        req("/api/action",{"action":"approve_release","release_id":rid,"expected_revision":3},model=True,expected=401)
        req("/api/login",{"password":password},extra={"Origin":"https://another.invalid"},expected=403)
        _,h=req("/api/login",{"password":password})
        session=h["Set-Cookie"].split(";",1)[0]
        assert "HttpOnly" in h["Set-Cookie"]
        assert req(f"/api/evidence/{attachment}",admin=True)[0]==evidence
        req("/api/action",{"action":"approve_release","release_id":rid,"expected_revision":3},admin=True,expected=409)
        req("/api/action",{"action":"set_rules","selection":"fixture","review":"fixture","test":"fixture","release":"fixture"},admin=True)
        assert req("/api/desk",admin=True)[0]["releases"][0]["revision"]==4
        assert req("/api/public")[0] == {"releases":[]}
        stop()
        start()
        assert tool("get_workbench",{})["releases"][0]["id"]==rid
        req("/api/desk",admin=True,expected=401)
        _,h=req("/api/login",{"password":password})
        session=h["Set-Cookie"].split(";",1)[0]
        assert req(f"/api/evidence/{attachment}",admin=True)[0]==evidence
        assert req("/api/logout",{},admin=True)[0]["ok"]
        print("PASS: admin/MCP permission split, release/PR/Issue, evidence bytes/private, approval guard, rules invalidation, persistence")
    finally:
        if server.poll() is None:
            stop()
