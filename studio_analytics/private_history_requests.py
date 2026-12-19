"""Same-origin boundary for private local history reads and controls."""
from urllib.parse import urlsplit
from fastapi import HTTPException


def same_origin(request, *, writing):
    headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    def forbidden():
        return HTTPException(403, "Otvori povijest unutar ove aplikacije.", headers=headers)
    site = request.headers.get("sec-fetch-site")
    if site is not None and site != "same-origin" and (writing or site != "none"):
        raise forbidden()
    origin = request.headers.get("origin")
    if writing and not origin:
        raise forbidden()
    if origin is not None:
        try:
            a = urlsplit(origin)
            correct = (a.scheme in ("https", "http") and a.scheme == request.url.scheme
                       and a.netloc.casefold() == request.url.netloc.casefold()
                       and a.username is None and not a.path and not a.query and not a.fragment)
        except ValueError:
            correct = False
        if not correct:
            raise forbidden()
