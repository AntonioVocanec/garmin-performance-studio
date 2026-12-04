"""Read packaged food declarations without sending diary or catalogue data."""
import json
import re
from collections import deque
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from threading import Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from ..repository import DomainError

_FIELDS = 'code,product_name_hr,product_name,brands,nutriments'
_MAX_RESPONSE_BYTES = 256 * 1024
_LOCK = Lock()
_REQUEST_TIMES = deque()
_CACHE = {}


def gtin(code):
    if not isinstance(code, str) or not re.fullmatch(r'(?:[0-9]{8}|[0-9]{12,14})', code):
        raise DomainError('Upiši EAN, UPC ili GTIN kod s 8, 12, 13 ili 14 znamenki.', 422)
    weighted_sum = sum(int(digit) * (3 if i % 2 == 0 else 1)
                       for i, digit in enumerate(reversed(code[:-1])))
    if (weighted_sum + int(code[-1])) % 10:
        raise DomainError('Kontrolna znamenka barkoda nije ispravna.', 422)
    return code.zfill(14)


def parse_product(payload, code):
    product = payload.get('product') if isinstance(payload, dict) else None
    if not isinstance(product, dict) or gtin(product.get('code')) != code:
        raise ValueError('Product code mismatch')
    name = next((value.strip() for value in (product.get('product_name_hr'), product.get('product_name'))
                 if isinstance(value, str) and value.strip()), '')
    brand = product.get('brands')
    nutrients = {}
    originals = []
    values = product.get('nutriments')
    if not isinstance(values, dict):
        values = {}
    for field, key in {'energy-kcal':'kcal', 'proteins':'protein', 'carbohydrates':'carbs',
                       'fat':'fat', 'fiber':'fiber', 'sugars':'sugars',
                       'added-sugars':'addedSugars', 'saturated-fat':'saturatedFat'}.items():
        field += '_100g'
        try:
            value = Decimal(str(values.get(field)))
            if not value.is_finite() or not 0 <= value <= 10000:
                continue
            value = value.quantize(Decimal('.000000001'), rounding=ROUND_HALF_UP).normalize()
        except InvalidOperation:
            continue
        originals.append({'nutrientId':field, 'value':format(value, 'f'), 'unit':'kcal' if key == 'kcal' else 'g'})
        nutrients[key] = format(value.quantize(Decimal('.001'), rounding=ROUND_HALF_UP).normalize(), 'f')
    return {'name':name[:150], 'brand':brand.strip()[:150] if isinstance(brand, str) else '',
            'code':product['code'], 'nutrients':nutrients, 'originalValues':originals}


def lookup(raw_code, code):
    now = monotonic()
    with _LOCK:
        if code in _CACHE and _CACHE[code][0] > now:
            return _CACHE[code][1]
        while _REQUEST_TIMES and now - _REQUEST_TIMES[0] >= 60:
            _REQUEST_TIMES.popleft()
        if len(_REQUEST_TIMES) >= 30:
            raise DomainError('Previše upita prema Open Food Facts. Pokušaj uskoro ili unesi deklaraciju ručno.', 429)
        _REQUEST_TIMES.append(now)
    # UPC-A and its zero-prefixed EAN representation refer to the same product.
    lookup_code = code[1:] if len(raw_code) == 12 else raw_code
    request = Request(f'https://world.openfoodfacts.org/api/v3/product/{lookup_code}?product_type=food&fields={_FIELDS}',
                      headers={'User-Agent':'GarminPerformanceStudio/1.0 (local nutrition dashboard)'})
    try:
        with urlopen(request, timeout=5) as response:
            body = response.read(_MAX_RESPONSE_BYTES + 1)
            if len(body) > _MAX_RESPONSE_BYTES:
                raise ValueError('Product response exceeds size limit')
            result = parse_product(json.loads(body, parse_float=Decimal), code)
    except HTTPError as error:
        error.close()
        if error.code != 404:
            raise DomainError('Open Food Facts trenutačno nije dostupan.', 503) from error
        result = None
    except (URLError, OSError, ValueError) as error:
        raise DomainError('Open Food Facts trenutačno nije dostupan ili je vratio neispravan zapis.', 503) from error
    with _LOCK:
        if len(_CACHE) >= 256:
            _CACHE.pop(next(iter(_CACHE)))
        _CACHE[code] = (monotonic() + (300 if result is None else 3600), result)
    return result
