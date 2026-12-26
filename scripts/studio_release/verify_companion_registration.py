"""Offline production MCP startup registration check.
Runs the real pinned overlay and SDK registration, but never starts provider
login or serves a transport. An unaligned nested hash must fail this check.
"""
import argparse
import ast
import json
import os
from pathlib import Path
import runpy
import sys

def read_set(node, constants):
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return read_set(node.left, constants) | read_set(node.right, constants)
    if isinstance(node, ast.Name):
        return constants[node.id]
    if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
            and node.func.id == "frozenset" and len(node.args) == 1 and not node.keywords):
        values = ast.literal_eval(node.args[0])
        assert isinstance(values, tuple) and all(isinstance(v, str) for v in values)
        return frozenset(values)
    raise ValueError("Unexpected reader contract")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--launcher", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True)
    args = parser.parse_args()
    # Read the exact Studio contract, not the live token or credentials.
    tree = ast.parse(args.source.read_text(encoding="utf-8-sig"))
    constants = {}
    for item in tree.body:
        if isinstance(item, ast.Assign) and len(item.targets) == 1 and isinstance(item.targets[0], ast.Name):
            name = item.targets[0].id
            if name in ("EXTENDED_READ_TOOLS", "READ_TOOLS"):
                constants[name] = read_set(item.value, constants)
    allowed = constants["READ_TOOLS"]
    overlay = runpy.run_path(str(args.launcher.resolve()))["checked_overlay"]()
    sys.meta_path.insert(0, overlay)
    # Force offline: SDK registration is real, the login and serving hooks are not.
    os.environ["GARMIN_MCP_TRANSPORT"] = "stdio"
    os.environ["GARMIN_ENABLED_TOOLS"] = ",".join(sorted(allowed))
    os.environ.pop("GARMIN_DISABLED_TOOLS", None)
    os.environ.pop("GARMIN_TOOL_PROFILE", None)
    import garmin_mcp as sdk
    calls = {"login_callbacks": 0, "transport": 0}
    sdk.load_credentials = lambda: ("offline@example.invalid", "offline")
    def no_login(*_a, **_kw):
        calls["login_callbacks"] += 1
        # deliberately do not execute the callback
    sdk._PendingGarminClient.start = no_login
    def verify(app, *a, **kw):
        assert kw.get("transport") == "stdio"
        calls["transport"] += 1
        names = set(app._tool_manager._tools)
        missing = allowed - names
        unexpected = names - allowed
        if missing or unexpected:
            raise RuntimeError(f"Registration mismatch: missing={sorted(missing)}, unexpected={sorted(unexpected)}")
        print(json.dumps({"registered":len(names), "login_suppressed":calls["login_callbacks"], "transport_suppressed":calls["transport"]}))
    sdk.FastMCP.run = verify
    sdk.main()
    assert calls == {"login_callbacks":1,"transport":1}

if __name__ == "__main__":
    main()

