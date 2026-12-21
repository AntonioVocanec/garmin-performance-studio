
"""Single supported guarded promotion entry for Garmin Studio.

The gate never grants approval. Each caller must provide the externally
reviewed exact plan hash and (for restart) separate restart permission.
The signed plan binds the evaluated recipe as well as the stamped index.
Old one-off operations outside this entry are not supported workflows.
"""
from __future__ import annotations

import argparse
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime
import json
from pathlib import Path
import runpy
import sys
from typing import Callable

sys.path.insert(0,str(Path(__file__).resolve().parent))
import production_identity as I

_ACTIVE=ContextVar("studio_release_gate",default=None)
PHASES=("switch","restore")


class RecoveryNeeded(I.IdentityError):
    """The switch failed and automatic repair was not authorized or did not verify."""


@dataclass(frozen=True)
class Context:
    plan: dict
    entry: Path
    manifest_path: Path
    wiki: Path
    journal: Path
    operation_lock: Path
    origins: tuple[str,str]
    entry_bytes: bytes
    plan_sha256: str


@dataclass(frozen=True)
class Hooks:
    preflight: Callable[[Context], None]
    switch: Callable[[Context, object], None]
    production_checks: Callable[[Context], dict]
    restore: Callable[[Context, object], None]


def verified_plan(plan, approved_sha, entry, recipe, manifest, wiki, journal, operation_lock, origins, restart_approved):
    paths=[Path(a).resolve() for a in (plan,entry,recipe,manifest,wiki,journal,operation_lock)]
    pn,en,rn,mn,wn,jn,ln=paths
    raw=pn.read_bytes()
    I.need(I.DIGEST.fullmatch(approved_sha) and I.sha(raw)==approved_sha,"approval does not bind this plan")
    doc=json.loads(raw)
    I.need(doc["schemaVersion"]==1 and doc["operation"] in ("activate","rollback") and
           doc["mode"] in ("static","restart"),"unsupported release plan")
    I.release_id(doc["release"]);I.release_id(doc["previousRelease"])
    declared=I.release_changes(doc.get("changes"))
    is_rollback=doc["operation"]=="rollback"
    I.need(any(row["kind"]=="rollback" for row in declared)==is_rollback,
           "changelog must accurately identify an approved rollback before switch")
    I.need(doc["release"]!=doc["previousRelease"],"identical prior and target release")
    for n in ("targetHTMLSHA256","previousHTMLSHA256","recipeSHA256"):
        I.need(I.DIGEST.fullmatch(doc[n]),"missing protected plan digest")
    I.need(type(doc["bootstrapWiki"]) is bool and type(doc["automaticRollbackAuthorized"]) is bool,
           "bootstrap/rollback policy must be explicit")
    I.need(not doc["bootstrapWiki"] or doc["operation"]=="activate","bootstrap cannot be used for rollback")
    I.need(doc["mode"]!="restart" or restart_approved is True,"separate Studio restart approval required")
    I.need(doc["mode"]!="static" or restart_approved is not True,"static plan must not authorize a restart")
    I.need(I.sha(rn.read_bytes())==doc["recipeSHA256"],"activation recipe digest differs")
    stamp=en.read_bytes()
    I.need(I.sha(stamp)==doc["targetHTMLSHA256"] and I.read_html_id(stamp)==doc["release"],
           "staged index does not match exact sealed release ID and bytes")
    I.need(ln.is_dir() and jn.is_dir() and jn!=ln,"publish requires distinct private lock and journal directories")
    origins=tuple(origins); I.validate_origins(origins)
    ctx=Context(doc,en,mn,wn,jn,ln,origins,stamp,approved_sha)
    return ctx,rn


def load_signed_hooks(ctx,recipe):
    I.need(I.sha(recipe.read_bytes())==ctx.plan["recipeSHA256"],"recipe changed after initial validation")
    scope=runpy.run_path(str(recipe),run_name="__studio_approved_recipe__")
    values=[scope[n] for n in ("preflight","switch","production_checks","restore")]
    I.need(all(callable(f) for f in values),"approved recipe API incomplete")
    return Hooks(*values)


def require_permit(ctx, permit, phase):
    I.need(phase in PHASES and _ACTIVE.get()==(ctx,permit,phase),"unguarded production operation")


def apply_entry(ctx,permit,path):
    require_permit(ctx,permit,"switch")
    I.atomic_write(path,ctx.entry_bytes)


def restore_entry(ctx,permit,path,previous_bytes):
    require_permit(ctx,permit,"restore")
    I.need(I.sha(previous_bytes)==ctx.plan["previousHTMLSHA256"],"rollback index digest differs")
    I.atomic_write(path,previous_bytes)


def check_prior(ctx,fetch):
    for origin in ctx.origins:
        served=fetch(origin)
        I.need(I.sha(served)==ctx.plan["previousHTMLSHA256"],"active baseline changed")
        if ctx.plan["bootstrapWiki"] and I.META_OPEN not in served and b'id="gps-production-version"' not in served:
            continue
        I.need(I.read_html_id(served)==ctx.plan["previousRelease"],"active prior release label differs")


def publish(ctx,hooks,*,fetch=I.read_index,wiki_write=I.atomic_write,clock=None):
    """Owns protected switch, after-checks, exact manifest, and mandatory Wiki finalizer."""
    clock=clock or (lambda:datetime.now().astimezone().isoformat(timespec="seconds"))
    with I.publish_lock(ctx.operation_lock):
        I.need(not ctx.manifest_path.exists(),"activation receipt already exists; use exact finalizer to reconcile")
        check_prior(ctx,fetch)
        hooks.preflight(ctx)
        check_prior(ctx,fetch)
        permit=object()
        try:
            token=_ACTIVE.set((ctx,permit,"switch"))
            try:
                hooks.switch(ctx,permit)
            finally:
                _ACTIVE.reset(token)
            proof=hooks.production_checks(ctx)
            I.need(isinstance(proof,dict) and proof.get("verified") is True,"required post-switch checks did not pass")
            manifest=dict(proof.get("manifest",{}))
            assets=dict(manifest.get("frontendFilesSha256",{}))
            I.need(assets.get("index.html")==ctx.plan["targetHTMLSHA256"],"runtime proof disagrees with sealed HTML")
            if ctx.plan["mode"]=="static":
                I.need(manifest.get("restart") is False,"static release runtime proof recorded a restart")
            checked_at=I.aware_time(clock())
            manifest.update(release=ctx.plan["release"],parent=ctx.plan["previousRelease"],at=checked_at,
                            deploymentPlanSHA256=ctx.plan_sha256,operation=ctx.plan["operation"],mode=ctx.plan["mode"],
                            previousRelease=ctx.plan["previousRelease"],changes=ctx.plan["changes"],
                            productionVerification="both-origins")
            rel=I.Release.from_manifest(manifest)
            I.verify_served(rel,ctx.origins,fetch)
            I.need(not ctx.manifest_path.exists(),"activation manifest unexpectedly exists")
            I.atomic_write(ctx.manifest_path,I.compact_json(manifest)+b"\n")
        except Exception as exc:
            if not ctx.plan["automaticRollbackAuthorized"]:
                raise RecoveryNeeded("no authorized automatic recovery; inspect instead of restarting again") from exc
            token=_ACTIVE.set((ctx,permit,"restore"))
            try:
                hooks.restore(ctx,permit)
                check_prior(ctx,fetch)
            except Exception as err:
                raise RecoveryNeeded("automatic recovery was not confirmed") from err
            finally:
                _ACTIVE.reset(token)
            raise I.IdentityError("production did not pass release checks; prior entry verified after repair") from exc
        # A Wiki-only issue is a recoverable publication problem, not an app rollback.
        return I.finalize(rel,ctx.plan["previousRelease"],checked_at,ctx.plan["operation"],ctx.origins,ctx.wiki,
                          ctx.journal,checks_passed=True,changes=ctx.plan["changes"],bootstrap=ctx.plan["bootstrapWiki"],fetch=fetch,wiki_write=wiki_write)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan",required=True)
    parser.add_argument("--approved-plan-sha",required=True)
    parser.add_argument("--entry",required=True)
    parser.add_argument("--recipe",required=True)
    parser.add_argument("--manifest",required=True)
    parser.add_argument("--wiki",required=True)
    parser.add_argument("--journal",required=True)
    parser.add_argument("--operation-lock",required=True)
    parser.add_argument("--origin",action="append",required=True)
    parser.add_argument("--restart-approved",action="store_true")
    args=parser.parse_args()
    ctx,path=verified_plan(args.plan,args.approved_plan_sha,args.entry,args.recipe,args.manifest,args.wiki,args.journal,
                           args.operation_lock,args.origin,args.restart_approved)
    result=publish(ctx,load_signed_hooks(ctx,path))
    print(json.dumps(result,indent=2,ensure_ascii=True))


if __name__=="__main__":
    # Keep one shared permit context when invoked by this CLI.
    sys.modules["production_publish"]=sys.modules[__name__]
    try:
        main()
    except I.WikiPending as exc:
        print(str(exc),file=sys.stderr)
        raise SystemExit(75) from exc
