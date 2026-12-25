"""One scheduler-owned today training package using the existing MCP session.

No new session, event loop, worker, source fan-out, history scan or alternate
provider. Existing manual ratio-history service shares admission ownership.
"""
from .local_mcp_refresh import RefreshJob, Outcome
from .load_ratio_history import ContractMissing, RateLimited, SourceAuthentication, SourceUnavailable

TOOL='get_studio_dated_load_ratio'


def _reader(mcp,scope,owner):
    def read(day):
        from garmin_mcp_source import SourceBlocked, SourceLimited
        # Same scheduler thread preserves the actual dispatch pacing marker.
        if scope()!=owner or mcp.current_producer()!=owner or not mcp.training_capability:
            raise SourceAuthentication('Source owner/capability changed')
        try:
            with mcp.refresh_permission():
                payload=mcp.read_bound(TOOL,{'date':str(day)},owner)
            marker=mcp.marker()
            if (scope()!=owner or mcp.current_producer()!=owner or marker is None or
                    not mcp.marker_current(marker)):
                raise SourceAuthentication('Source producer changed')
        except SourceLimited:
            raise RateLimited from None
        except SourceBlocked as exc:
            if exc.status in (401,403):
                raise SourceAuthentication from None
            raise SourceUnavailable from None
        if not isinstance(payload,dict) or payload.get('training_contract')!='studio-dated-training-v1':
            raise ContractMissing
        return {**payload,'_mcpProducer':marker}
    return read


def history_ready(core,mcp,scope,service):
    owner=scope()
    return bool(service is not None and owner is not None and mcp.current_producer()==owner
                and mcp.guard.blocked() is None and mcp.tools is not None and TOOL in mcp.tools
                and getattr(mcp,'training_capability',False) and service.history_ready_sync())


def run_history(core,mcp,scope,service,deadline):
    if not history_ready(core,mcp,scope,service):return {'state':'deferred','publishedKeys':[]}
    return service.refresh_requested_sync(_reader(mcp,scope,scope()),deadline)


def make_job(core,mcp,scope,service):
    def run():
        # The loaded companion is both explicitly configured and advertises the
        # extended, independently dated contract. Old companion stays untouched.
        if mcp.tools is None or TOOL not in mcp.tools or not getattr(mcp,'training_capability',False):
            return Outcome('deferred')
        owner=scope()
        if owner is None or mcp.current_producer()!=owner:
            return Outcome('blocked')
        read = _reader(mcp,scope,owner)
        return service.refresh_today_sync(read)
    # The companion does two SDK calls within one MCP request. It is not a
    # proven single physical read and MUST NOT be included among fast_keys.
    return RefreshJob('training_status_load',600,run,retry=600)
