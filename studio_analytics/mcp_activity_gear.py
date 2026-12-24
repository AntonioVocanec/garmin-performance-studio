"""Passive, identity-bound activity gear projection of the existing MCP archive.

The installed MCP activity stage retains names, not inventory usage, UUIDs or
lifetime statistics. Keep this projection deliberately partial; never fabricate
rich inventory fields or initiate a second provider call for a recorded slot.
"""
from sqlite3 import Error
from .mcp_activity_refresh import activity_id, _current, bound_record, text
from .period_archive_retention import _ref
from .run_archive import LocalRuns, LOCK
from .mcp_activity_gear_companion_contract import project


def _unavailable():
    return dict(ok=False,status=503,_noSourceRead=True,partial=True,
                message='Lokalna oprema za ovu aktivnost jos nije dostupna.')


def local_activity_gear(core, aid, scope):
    """Return a local response, or None only for a genuinely uncovered slot.

    This is not a producer: an immutable persisted account and activity identity
    suffice even after restart. A foreign, damaged or pending recorded slot
    must not turn a passive page read into another native/remote request.
    """
    aid=activity_id(aid)
    if not aid:return _unavailable()
    try:
        with core.archive_connection() as db:row=_current(db,aid)
        if not row:return None
        store=LocalRuns(core.ARCHIVE_PATH)
        with LOCK:
            saved=store.read(row)
            if not saved and store.path(row,'metrics').exists():return _unavailable()
            if 'mcpActivity' not in saved:return None
            if not isinstance(scope,(tuple,list)) or len(scope)!=2 or scope[0]!=_ref(core.ARCHIVE_PATH):return _unavailable()
            entry=bound_record(saved,scope)
            if not entry:return _unavailable()
            attempts=entry.get('attempts')
            if not isinstance(attempts,dict):return _unavailable()
            attempt=attempts.get('gear',{})
            if not isinstance(attempt,dict):return _unavailable()
            state=attempt.get('state');partial=False
            if state=='verified' and attempt.get('fetchedAt') and 'gearRich' in entry:
                rich=entry['gearRich']
                if project(rich,aid)['items']!=rich:return _unavailable()
                items=core.normalize_garmin_gear_inventory(rich)['items']
                if list(dict.fromkeys(item['name'] for item in items))!=entry.get('gear'):return _unavailable()
                # Exact same v2 SDK route as native fallback, not legacy names.
            elif state=='confirmed-absent' and not entry.get('gear') and attempt.get('checkedAt'):
                items=[]
            elif state=='verified' and attempt.get('fetchedAt'):
                partial=True;names=entry.get('gear')
                if not isinstance(names,list) or not 0<len(names)<=50 or any(text(n,150) is None for n in names):return _unavailable()
                if len(names)!=len(set(names)):return _unavailable()
                items=[{'name':name} for name in names]
            else:return _unavailable()
        if core.garmin_mcp_source.client.current_scope()!=scope:return _unavailable()
        return {'ok':True,'partial':partial,'_noSourceRead':True,'freshness':'local',
                'data':dict(available=True,items=items,linkedCount=len(items),source='Garmin MCP',
                            profileBound=True,partial=partial,fetchedAt=attempt.get('fetchedAt') or attempt.get('checkedAt'))}
    except (OSError,ValueError,TypeError,KeyError,AttributeError,Error):
        return _unavailable()


def activity_gear_response(core, aid, scope, native_fallback):
    """Selective rollout: confirmed empty is complete; names are not rich parity.

    Positive MCP projections cannot yet replace the pre-existing rich Garmin
    route without losing usage counters and remaining distance. Retain the old
    native fallback as its own whole result, never merge it into the account-
    bound MCP record or relabel its provenance. A blocked or denied local slot
    must not fall through. If the existing native route is unavailable, the
    validated local names are useful as a partial local response.
    """
    local=local_activity_gear(core,aid,scope)
    if local is None:return native_fallback()
    if not local.get('ok') or not local.get('partial'):return local
    native=native_fallback()
    if core.garmin_mcp_source.client.current_scope()!=scope:return _unavailable()
    data=native.get('data') if isinstance(native,dict) and native.get('ok') else None
    # An empty native result cannot erase a verified non-empty MCP projection.
    # Do not join items by display name, UUID guess, or current installation pin.
    if isinstance(data,dict) and isinstance(data.get('items'),list) and data['items']:
        return native
    return local
