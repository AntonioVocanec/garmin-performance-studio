"""Named manual pickers only. Read a single immutable local generation per request."""
from contextlib import closing
import os
from pathlib import Path
import re
import unicodedata
import sqlite3
import zlib

from ..repository import DomainError
from . import matvaretabellen as no, usda_local_refresh as refresh, usda_local_store as store
from .food_names_hr import HR_FOODS
from .usda_search import fold, search_terms, ranked_results

_GENERIC = ('Foundation','SR Legacy')
_RAW = {'raw','uncooked','dry','unprepared'}
_COOKED = {'cooked','boiled','simmered','steamed','baked','roasted','grilled','fried'}
_PERCENT = re.compile(r'^pct(?:lt|le|gt|ge)?\d+(?:d\d+)?(?:to\d+(?:d\d+)?)?z$')
_INTERRUPTED = (OSError, sqlite3.Error, ValueError, zlib.error, refresh.CatalogUnavailable)


def _root(core):
    configured=os.environ.get('GPS_USDA_CATALOG_ROOT') or getattr(core,'ENV',{}).get('GPS_USDA_CATALOG_ROOT')
    if configured:return Path(configured)
    # No user database queries; colocate the public catalogue next to the private DB, not inside it.
    return Path(core.ARCHIVE_PATH).parent / 'usda-catalog'


def _basis_ok(record):
    return record.get('dataType') in _GENERIC or (
        record.get('dataType') == 'Branded' and record.get('_studioBasis') == '100 g')


def _equiv(w):
    if w in no._PRODUCE_FORMS:return no._PRODUCE_FORMS[w]
    if w in ('yoghurt','yogurt'):return 'yogurt'
    if w in ('eggs','bananas','oats','apples','nuts','carrots','beans','grapes','peanuts'):return w[:-1]
    if w == 'potatoes':return 'potato'
    if w == 'berries':return 'berry'
    if w == 'strawberries':return 'strawberry'
    return w


def _claims_text(value):
    # "zero added sugar" is not "zero sugar"; classify the qualified form first.
    v=no.normalize(value)
    v=re.sub(r'\b(?:zero|0) (?:g )?(?:of )?(?:added sugars?|sugars? added)\b','no added sugar',v)
    return re.sub(r'\b(?:zero|0) (?:g )?(?:of )?sugars?\b','sugar free',v)



# Only explicit publisher wording in the food description can prove these textual
# matches. This does not certify absence of allergens or replace the current label.
_EXCLUSION = {
    # Use compound and part names before their broad ingredient words: e.g.
    # "no egg whites" is not "no eggs", and "peanut oil free" isn't "peanut free".
    'egg white': (r'egg whites?', r'bjelanjaka'), 'yolk': (r'(?:egg )?yolks?', r'zumanjaka'),
    'milk powder': (r'milk powder', r'mlijeka u prahu'), 'milk protein': (r'milk proteins?', r'mlijecnih proteina'),
    'wheat flour': (r'wheat flour', r'psenicnog brasna'), 'peanut oil': (r'peanut oil', r'ulja kikirikija'),
    'palm oil': (r'palm oil', r'palminog ulja'), 'tree nut': (r'tree nuts?', r'orasastih plodova'),
    'nut': (r'nuts?', r'orasida'), 'sodium': (r'sodium', r'natrija'), 'salt': (r'salt', r'soli'),
    'egg': (r'eggs?', r'jaja|jajeta'), 'gluten': (r'gluten', r'glutena'),
    'lactose': (r'lactose', r'laktoze'), 'milk': (r'milk', r'mlijeka'),
    'dairy': (r'dairy', r'mlijecnih proizvoda'), 'wheat': (r'wheat', r'psenice'),
    'peanut': (r'peanuts?', r'kikirikija'), 'soy': (r'soy(?:a)?', r'soje'),
}
_EN_ING = '(?:' + '|'.join(en for en,hr in _EXCLUSION.values()) + ')'
_HR_ING = '(?:' + '|'.join(hr for en,hr in _EXCLUSION.values()) + ')'
_EXCLUSION_RULES=(
    re.compile(r'\b(?:without|free (?:of|from)|contains no|no) ('+_EN_ING+r'(?: (?:and|or) '+_EN_ING+r')*)\b(?! (?:added|flavou?r(?:ing)?s?|extracts?|powders?|proteins?|whites?|yolks?|oils?|flours?)\b)'),
    re.compile(r'\b('+_EN_ING+r'(?: (?:and|or) '+_EN_ING+r')*) free\b(?! (?:range|from|of|diets?))'),
    re.compile(r'\bbez ('+_HR_ING+r'(?: (?:i|ili) '+_HR_ING+r')*)\b'),
)
_NEGATED_CLAIM = re.compile(r'\b(?:not|never|isn t|isnt|nisu|nije|ne)\b[^,;:.()!?]{0,50}$')
_UNCERTAIN_CLAIM = re.compile(r'\b(?:may|might|could) (?:contain|be)\b[^,;:.()!?]{0,35}$')
def _label_exclusions(value, *, query=False):
    # Keep clause punctuation: "EGG, FREE RANGE" is not "egg-free".
    t=unicodedata.normalize('NFKD',value.casefold())
    t=''.join(c for c in t if not unicodedata.combining(c))
    t=re.sub(r"[-‐‑–—'’]+",' ',t)
    t=re.sub(r'\s+',' ',t)
    exclusions=set()
    for pattern in _EXCLUSION_RULES:
        def consume(m):
            if _NEGATED_CLAIM.search(m.string[:m.start()]) or _UNCERTAIN_CLAIM.search(m.string[:m.start()]):
                return m.group(0)
            for noun in re.split(r' (?:and|or|i|ili) ', m.group(1)):
                for key,(en,hr) in _EXCLUSION.items():
                    if re.fullmatch(en+'|'+hr,noun):exclusions.add(key)
            return ' ' if query else m.group(0)
        t=pattern.sub(consume,t)
    if query and exclusions:t=re.sub(r'^\s*(?:and|i)\b|\b(?:and|i)\s*$',' ',t)
    return exclusions,t


def _label_without_mark(record):
    # A claim is evidence only when the publisher states it for the food, not
    # when it merely repeats its own brand. Work on a comparison copy (never
    # modify the displayed declaration). Preserve punctuation between clauses.
    source = record['description']
    fields = [record[k] for k in ('brandName','brandOwner') if record.get(k)]
    if not fields:
        return source
    def clean(s):
        return ''.join(c for c in unicodedata.normalize('NFD', s.casefold())
                       if not unicodedata.combining(c))
    text = clean(source)
    marks = {tuple(re.findall(r'[^\W_]+', clean(s))) for s in fields}
    marks.discard(())
    consumed = set()
    def already_accounted(t):
        return any(t == mark[i:i+len(t)] for mark in consumed
                   for i in range(len(mark)-len(t)+1))
    for tokens in sorted(marks, key=len, reverse=True):
        mark = ' '.join(tokens)
        excluded, rest = _label_exclusions(mark, query=True)
        sugar, extra = no._sugar_claims(_claims_text(rest))
        if not (excluded or sugar):   # ordinary overlapping food/brand words are not claims
            continue
        if already_accounted(tokens):
            continue
        words = r'[\W_]+'.join(map(re.escape,tokens))
        # Eat a single matching prefix, not every copy of a claim. A
        # separate "sugar free" statement after the brand remains evidence.
        m = re.match(r'^[\W_]*'+words+r'(?![^\W_])',text)
        if m:
            text = text[m.end():].lstrip(' \t,;:|/.-–—®™')
            consumed.add(tokens)
        elif extra.strip():
            # A distinctive complete brand after a delimiter is attribution
            # too ("chocolate candy - Sugar Free Kitchen"). A bare generic
            # trailing claim remains subject to the existing comma-field rule.
            m = re.search(r'[,;:|/–—-]\s*'+words+r'[\W_]*$',text)
            if m:
                text = text[:m.start()]
                consumed.add(tokens)
    # Keep historical comma-separated commercial-field behavior. A mark that
    # was already accounted for must not erase a separate repeated declaration.
    standalone = {' '.join(t) for t in marks if not already_accounted(t)}
    return ','.join(part for part in text.split(',') if fold(part) not in standalone)

def _words(q):
    claims,rem=no._sugar_claims(_claims_text(q))
    if claims and not claims <= no.publisher_sugar_claims(q,_claims_text):
        # A complete source name may itself deny that claim. Keep the
        # original tokens for literal search; never turn that into a request for it.
        claims,rem=set(),no.normalize(q)
    words=no.query_words(rem)
    requested={_equiv(w) for w in words}
    return claims,words,requested


def _match(record,claims,requested,excluded=frozenset()):
    if not _basis_ok(record) or record.get('discontinuedDate'):return False
    if excluded:
        label=_label_without_mark(record)
        if not excluded <= _label_exclusions(label)[0]:return False
        # A cookie sold by a company called 'Bread' isn't a hit for 'gluten free bread'.
        if requested and not requested & {_equiv(w) for w in no.normalize(label).split()}:return False
    name=no.normalize(record['description'])
    present={_equiv(w) for w in name.split()}
    if claims and not claims<=no.publisher_sugar_claims(record['description'],_claims_text):return False
    if requested & no._negative_name_words(record['description']):return False
    if requested & {'cooked','boiled'} and (not present & _COOKED or present & _RAW):return False
    if requested & {'raw','uncooked'} and (not present & _RAW or present & _COOKED):return False
    if not {w for w in requested if _PERCENT.fullmatch(w)}<=present:return False
    brand={_equiv(w) for k in ('brandName','brandOwner') for w in no.normalize(record.get(k) or '').split()}
    available=present|brand
    for word in requested:
        if word in available:continue
        if word=='cooked' and present & _COOKED:continue
        if word in ('raw','uncooked') and present & _RAW:continue
        return False
    return True


# Treat whole ingredient names consistently in either language, without stripping a
# brand, amount, claim, or attribute from the user's query. Additional spellings
# below are food-name vocabulary, never product substitutions.
_IDENTITY_SYNONYMS=(
    ('chickpea','chickpeas','chick pea','chick peas','garbanzo bean','garbanzo beans'),
    ('tomato','tomatoes'),('potato','potatoes'),
)
_INFLECTIONS={v:g for g in _IDENTITY_SYNONYMS for v in g}
_KNOWN_FOODS=frozenset(no.ALIASES.values())
# Only a whole-grain name, alone or with one preparation word, uses this
# policy. Brands, flour, mixed dishes and qualified claims use normal lookup.
_PLAIN_GRAINS = frozenset({'quinoa','buckwheat','barley'})
# These noun aliases apply only to the whole-grain grammar below, not brand or product phrases.
_GRAIN_NAMES_HR = {'kvinoja':'quinoa', 'heljda':'buckwheat', 'jecam':'barley'}
_GRAIN_LABEL_WORDS = frozenset('whole grain grains seed seeds wholegrain red black white tricolor tricolour organic plain raw uncooked dry unprepared cooked boiled steamed'.split())
_GRAIN_STATES = {'raw':'raw','uncooked':'raw','dry':'raw','cooked':'cooked','boiled':'boiled','steamed':'steamed'}
# State inflections belong only to the whole-grain two-token grammar. A dried
# or roasted product is not necessarily raw, and a brand/recipe is never
# reduced to its grain. These are query equivalents, not declaration edits.
_GRAIN_STATE_HR = {
    **dict.fromkeys(('sirov','sirovi','sirova','sirovo',
                     'suh','suhi','suha','suho',
                     'nekuhan','nekuhani','nekuhana','nekuhano'), 'raw'),
    **dict.fromkeys(('kuhan','kuhani','kuhana','kuhano'), 'cooked'),
}
def _grain_intent(query):
    words=[_GRAIN_NAMES_HR.get(w,w) for w in no.normalize(query).split()]
    if len(words)==1 and words[0] in _PLAIN_GRAINS:return words[0],None
    if len(words)==2:
        for grain,state in (words,words[::-1]):
            if grain in _PLAIN_GRAINS:
                # Translate only a supported single state next to a known named grain.
                # Never remove a brand, flour, mixed dish, or other qualifier.
                state = _GRAIN_STATE_HR.get(state, no.ALIASES.get(state, state))
                if state in _GRAIN_STATES:return grain,_GRAIN_STATES[state]
    return None

_NOT_FOODS=_RAW | _COOKED | {'frozen','dried'}
def _plain_group(q):
    name=no.normalize(q)
    name=no.ALIASES.get(name,name)
    if not name or set(name.split()) & _NOT_FOODS or not re.fullmatch(r'[a-z ]+',name):return (),False
    known=name in _KNOWN_FOODS or name in _INFLECTIONS
    if ' ' in name and not known:return (),False  # Never rewrite explicit brand/qualifier.
    if name in _INFLECTIONS:return _INFLECTIONS[name],True
    if ' ' in name:return (name,),True
    if name.endswith('ies'):alt=name[:-3]+'y'
    elif name.endswith('s') and not name.endswith(('ss','us')):alt=name[:-1]
    elif name.endswith('y') and len(name)>1 and name[-2] not in 'aeiou':alt=name[:-1]+'ies'
    else:alt=name+'s'
    return tuple(dict.fromkeys((name,alt))),known or alt in _KNOWN_FOODS

def _main_ingredient(description, group, grain_state=None):
    # For "Grape leaves" and "Peanut butter cookies" overlap is not identity.
    # USDA also prefixes real foods with a classification e.g. "Nuts, almonds".
    if len(group)==1 and group[0] in _PLAIN_GRAINS:
        words=set(no.normalize(description).split())
        allowed = _GRAIN_LABEL_WORDS
        if group[0]=='barley':allowed=allowed|{'pearled','hulled','hulless'}
        elif group[0]=='buckwheat':allowed=allowed|{'groat','groats','hulled'}
        if group[0] not in words or not (words - {group[0]}) <= allowed:return False
        raw=bool(words & {'raw','uncooked','dry','unprepared'})
        cooked=bool(words & {'cooked','boiled','steamed'})
        if raw and cooked:return False
        if grain_state=='raw':return raw
        if grain_state=='cooked':return cooked
        return grain_state is None or grain_state in words
    parts=[no.normalize(p) for p in re.sub(r'\([^)]*\)','',description).split(',')]
    if parts[0] in group:return True
    if len(parts)>1:
        if parts[0] in {'nuts','seeds','fish','legumes','peas'} and parts[1] in group:return True
        if parts[0] in {'cheese','oil'} and parts[1]+' '+parts[0] in group:return True
    return False

# Some HR aliases name an identity AND a declared fat class. Unlike "svjezi
# sir", "posni sir" cannot be reduced to the English head noun alone.
# Match the published product wording, never assign a class from grams or %.
_LEAN_ALIAS = re.compile(r'\bposni sir\b')
_LOWFAT = re.compile(r'\blow ?fat\b')
_NONFAT = re.compile(r'\b(?:non ?fat|fat free)\b')
_OTHER_FAT = re.compile(r'\b(?:full ?fat|whole milk|creamed|reduced fat)\b')
# English descriptors surrounding this supported identity may be spaced,
# hyphenated or joined. Keep the rest of the original query (brand, %, etc.).
_COTTAGE = re.compile(r'\bcottage\s+cheese\b',re.I)
_COTTAGE_FAT = re.compile(r'\b(?:low[ -]?fat|non[ -]?fat|fat[ -]free)\b',re.I)

def _fat_intent(q):
    if _LEAN_ALIAS.search(no.normalize(q)):return q,'lean'
    if _COTTAGE.search(q):
        m=_COTTAGE_FAT.search(q)
        if m and not _NEGATED_CLAIM.search(q[:m.start()].lower()):
            return (q[:m.start()]+' '+q[m.end():]).strip(), 'low' if m.group().lower().startswith('low') else 'none'
    return q,None

def _qualifies(name, grade):
    if not grade:return True
    name=no.normalize(name)
    if _OTHER_FAT.search(name):return False
    # A fat-free added ingredient is not proof about the named product itself.
    name=re.split(r'\b(?:with|contains|containing|from|using)\b',name,maxsplit=1)[0]
    rules=(_LOWFAT,_NONFAT) if grade=='lean' else (_LOWFAT,) if grade=='low' else (_NONFAT,)
    return any(not (_NEGATED_CLAIM.search(name[:m.start()]) or _UNCERTAIN_CLAIM.search(name[:m.start()]))
               for pattern in rules for m in pattern.finditer(name))

def _plain_usda(db, group, lean=False, grain_state=None):
    rows={}
    # Query the generic partition directly: thousands of flavour-named packaged
    # goods can legitimately rank ahead of whole foods in an unrestricted index.
    stems=[]
    for form in sorted(group,key=len):
        if any(form.startswith(stem) for stem in stems):continue
        stems.append(form)
    for term in stems:
        for food in store.search(db,term,100,data_types=_GENERIC):
            if (not food.get('discontinuedDate') and _qualifies(food['description'],lean) and _main_ingredient(food['description'],group,grain_state)):
                rows.setdefault(food['fdcId'],food)
    return rows

def _plain_norway(q, group, lean=False, grain_state=None):
    found={}
    try:
        if len(group)==1 and group[0] in _PLAIN_GRAINS:
            # Filter before the public search result limit; a flour/mixture is not
            # an alternative for plain grain. Preserve each original record and ID.
            rows=[(len(name),name,i,food['foodName']) for i,name,_,_,food in no.catalogue()[2]
                  if _main_ingredient(food['foodName'],group,grain_state)]
            return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':i,'name':label}
                    for _,_,i,label in sorted(rows)[:15]]
        for lookup in dict.fromkeys((q,*group)):
            for h in no.search(lookup):
                if _qualifies(h['name'],lean) and _main_ingredient(h['name'],group):found.setdefault(h['sourceId'],h)
            if found:break
    except DomainError as exc:
        if exc.status!=503:raise
        raise DomainError('Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.',503) from exc
    return list(found.values())[:15]


# The generic alias "rolled oats" -> "oatmeal" is for finding plain oats,
# not for matching a branded oat cookie/bar or prepared porridge. When other
# terms qualify this ingredient, keep them and require the source's oat form.
_ROLLED_PHRASE=re.compile(r'\b(?:rolled[\s-]+oats?|old[\s-]+fashioned[\s-]+oats?|oat[\s-]+flakes?|(?:zobene|ovsene)[\s-]+pahuljice)\b',re.I)
_OAT_COMPOSITE=frozenset("ball balls bar bars granola cookie cookies biscuit biscuits bread cake cakes candy cereal bites pancake pancakes pudding porridge drink milk muffin muffins".split())
_OAT_LABEL=frozenset("oat oats oatmeal flake flakes rolled old fashioned regular whole grain grains wholegrain overnight gluten free organic quick cooking cook dry raw uncooked unprepared thick hearty classic extra traditional natural pure premium original plain jumbo large small of bag box bags pack packs each ounce ounces oz fl lb lbs g kg gm gr gram grams canister cannister container tub pct100z".split())
def _rolled_intent(q):
    m=_ROLLED_PHRASE.search(q)
    if not m or set(no.normalize(q).split()) & _OAT_COMPOSITE:
        return None
    words='old fashioned oats' if m.group().lower().startswith('old') else 'oats'
    return q[:m.start()]+words+q[m.end():]

def _is_rolled_product(record):
    # Proof belongs to the publisher's *food* label. Remove brand wording and
    # require a plain-grain description, not "cookies with rolled oats".
    text=no.normalize(record['description'])
    for k in ('brandName','brandOwner'):
        mark=no.normalize(record.get(k) or '')
        if mark:text=re.sub(r'(?<!\S)'+re.escape(mark)+r'(?!\S)',' ',text)
    parts=set(text.split())
    form='rolled' in parts or {'old','fashioned'} <= parts or bool(parts&{'flake','flakes'})
    if not form or not parts&{'oat','oats','oatmeal'}:return False
    return all(w in _OAT_LABEL or w.isdecimal() for w in parts)


def _exact_named_food(q, label):
    # Compare complete publisher/user labels, not keywords. Keep percentage and
    # absence-claim semantics even if punctuation or letter case differs.
    return (no.normalize(q) == no.normalize(label) and
            _label_exclusions(q)[0] == _label_exclusions(label)[0] and
            no._sugar_claims(_claims_text(q))[0] == no._sugar_claims(_claims_text(label))[0])


def _rolled_snapshot(q, grain, claims, requested, excluded):
    # The fallback's normal alias turns rolled oats into oatmeal before ranking.
    # Inspect the published label instead. A named composite can match itself;
    # broad grain queries require flakes, not a biscuit, porridge or date ball.
    literal=no.normalize(q)
    matches=[]
    for food_id, name, _, _, row in no.catalogue()[2]:
        if not any(w in name for w in ('oat','flake')):continue
        label=row['foodName']
        exact=name==literal and _exact_named_food(q,label)
        record={'dataType':'Foundation','description':label}
        if exact or (grain and _is_rolled_product(record) and _match(record,claims,requested,excluded)):
            matches.append((not exact,len(name),name,food_id,label))
    return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':i,'name':label}
            for _,_,_,i,label in sorted(matches)[:15]]


def _hit(detail):
    return {**detail,'foodNutrients':[{'nutrientId':n.get('nutrient',{}).get('id'),
        'value':n.get('amount'),'unitName':n.get('nutrient',{}).get('unitName')} for n in detail.get('foodNutrients') or []]}



# Only intercept the plain grain with an explicit cooking state. Do not lose a
# brand, variety, or derived-product noun by rewriting a longer query.
_RICE_STATE = {
    'suha':'dry','suhi':'dry','suho':'dry','sirova':'raw','nekuhana':'dry',
    'dry':'dry','raw':'raw','uncooked':'dry','unprepared':'dry',
    'kuhana':'cooked','kuhano':'cooked','cooked':'cooked',
}
_RICE_TYPE = {'bijela':'white','white':'white','smeda':'brown','smeđa':'brown',
              'brown':'brown','crna':'black','black':'black','crvena':'red','red':'red',
              'divlja':'wild','wild':'wild','basmati':'basmati','jasmine':'jasmine','jasmin':'jasmine'}

# Ordinary qualified whole-legume queries: resolve the identity first and then
# require the publisher's state. "green" in *green beans* cannot qualify peas
# in a mixed dish. Brands, percentages, exclusions and explicit recipes stay
# on the general path, without dropping any of the user's extra words.
_LEGUME_TERM = re.compile(r'\b(?:chick\s*peas?|garbanzo beans?|slanutak|slanutka)\b')
_PEA_TERM = re.compile(r'\b(?:peas?|grasak|graska)\b')
_LEGUME_STATE = {
    'canned':'canned','tinned':'canned','konzervirani':'canned','konzerviran':'canned',
    'drained':'drained','ocijedeni':'drained','ocijeđeni':'drained','ocijeden':'drained','ocijeđen':'drained',
    'uncooked':'uncooked','nekuhani':'uncooked','raw':'raw','sirovi':'raw',
    'dry':'dry','dried':'dry','suhi':'dry','cooked':'cooked','kuhani':'cooked','boiled':'boiled',
    'frozen':'frozen','smrznuti':'frozen','smrznut':'frozen',
    'zamrznuti':'frozen','zamrznut':'frozen','green':'green','zeleni':'green','yellow':'yellow','zuti':'yellow',
}
_LEGUME_STATES = set(_LEGUME_STATE.values())
_LEGUME_DESCRIPTION = _LEGUME_STATES | set(
    'whole shelled split dried tinned fresh unprepared prepared mature immature seeds solids liquids '
    'liquid rinsed rinsing boiled cooked boiled steamed without with salt added sodium and '
    'from water regular plain organic garden english peas sweet salted unsalted'.split())

def _legume_words(s):
    return _PEA_TERM.sub('pea',_LEGUME_TERM.sub('chickpea',fold(s))).split()

# "Canned and drained" expresses two simultaneous preparation states of one
# food. Only accept that conjunction between known preparation words in the
# query, never in place of an ingredient, disjunction, negation, or brand.
_LEGUME_PREPARATIONS = _LEGUME_STATES - {'green','yellow'}

def _legume_intent(q):
    words = _legume_words(q)
    if any(w in ('and','i') for w in words):
        words = [w for i,w in enumerate(words) if not (
            w in ('and','i') and 0 < i < len(words)-1
            and _LEGUME_STATE.get(words[i-1]) in _LEGUME_PREPARATIONS
            and _LEGUME_STATE.get(words[i+1]) in _LEGUME_PREPARATIONS)]
    roots = [w for w in words if w in ('pea','chickpea')]
    if len(roots) != 1 or len(words) == 1 or any(w not in roots and w not in _LEGUME_STATE for w in words):
        return None
    return roots[0], frozenset(_LEGUME_STATE[w] for w in words if w not in roots)

def _legume_label(label, intent):
    root, needed = intent
    # USDA may give the synonym in parentheses before its preparation state.
    # Do NOT remove arbitrary parenthetical ingredients from a mixed food.
    label = re.sub(r'\((?:garbanzo beans?|chick\s*peas?)(?:,\s*bengal gram)?\)', '', label, flags=re.I)
    parts = [_legume_words(p) for p in label.split(',')]
    head = parts[0]
    if not head:
        return False
    if head == ['pea'] and len(parts)>1 and parts[1] and parts[1][0]=='chickpea':
        head = parts[1]  # Norway "Peas, chick peas, canned"
        parts = parts[1:]
    if root not in head or any(w != root and w not in _LEGUME_DESCRIPTION for w in head):
        return False
    tail = [w for chunk in parts for w in chunk]
    if any(w != root and w not in _LEGUME_DESCRIPTION for w in tail):
        return False
    terms = {_LEGUME_STATE.get(w,w) for w in tail}
    if 'boiled' in terms or 'steamed' in terms:
        terms.add('cooked')
    if needed & {'raw','uncooked','dry'} and terms & {'cooked','canned'}:
        return False
    return needed <= terms

def _legume_queries(intent):
    root, states = intent
    names = ('chickpea','chick pea','garbanzo bean') if root=='chickpea' else ('pea',)
    # FTS limits individual result counts; lead with the actual form and
    # never allow an index hit alone to stand in for the label validation.
    states = sorted(states)
    return list(dict.fromkeys(' '.join([name, *rest]) for name in names
                for rest in (states, *([s] for s in states), [])))

def _legume_snapshot(q,intent):
    literal = _complete_publisher_label(q)
    out = []
    for source_id,name,_,_,record in no.catalogue()[2]:
        if not any(w in name for w in ('pea','garbanzo')):
            continue
        label = record['foodName']
        if _legume_label(label,intent):
            out.append((_complete_publisher_label(label)!=literal,len(label),label,source_id))
    return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':i,'name':label}
            for _,_,label,i in sorted(out)[:15]]

# A request for an ordinary, whole potato is not a request for starch, snacks,
# sweet potatoes, or prepared dishes. Only recognize an entire unqualified noun
# and an optional cooking state; let explicit brands/products use normal search.
_POTATO_NOUN = {'potato', 'potatoes', 'krumpir', 'krumpiri'}
_POTATO_STATE = {
    'raw':'raw', 'uncooked':'raw', 'sirov':'raw', 'sirovi':'raw',
    'cooked':'cooked', 'kuhan':'cooked', 'kuhani':'cooked',
    'boiled':'boiled', 'baked':'baked', 'pecen':'baked', 'peceni':'baked',
}
# The publisher lists the main food in its first field, but also has entries
# such as "Potatoes, french fries, frozen" and a comma-separated vegetable mix.
_POTATO_DISH = frozenset('sweet yam carrot carrots onion onions celeriac leek swede mix mixed mixture mashed mash flakes starch flour powder soup gratin gratinated scalloped french fries fried chips crisps snacks salad dumplings sauce cream butter cheese milk bread pancake pancakes hash browns croquettes'.split())

def _potato_intent(query):
    words = no.normalize(query).split()
    if not 1 <= len(words) <= 2 or sum(w in _POTATO_NOUN for w in words) != 1:
        return None
    other = [w for w in words if w not in _POTATO_NOUN]
    return _POTATO_STATE.get(other[0]) if other else 'plain'

def _potato_key(name, state):
    if no.normalize(name.split(',', 1)[0]) not in {'potato','potatoes'}:
        return None
    normalized = no.normalize(name)
    words = set(normalized.split())
    if words & _POTATO_DISH:
        return None
    raw = bool(words & {'raw','uncooked'})
    cooked = bool(words & {'boiled','baked','roasted','steamed','cooked','simmered','grilled'})
    if raw and cooked or (state == 'raw' and not raw) or (state == 'cooked' and not cooked):
        return None
    if state in {'baked','boiled'} and state not in words:
        return None
    # Return varieties independently. Prefer ordinary raw entries for the plain
    # ingredient, and boiled before oven-roasted for a generic "cooked" query.
    priority = (not raw if state == 'plain' else
                'boiled' not in words if state == 'cooked' else False)
    return (priority, 'salted' in words, len(normalized), normalized)

def _ordinary_potatoes(active, state, micro_ids):
    try:
        with closing(_generation_db(active)) as db:
            rows = {}
            # The English singular alone can fill a ranked, capped page with
            # derived foods. Also search the published plural and state, then
            # classify the primary label before applying the UI result cap.
            suffixes = {'raw':('raw','uncooked'), 'cooked':('cooked','boiled','baked','steamed','roasted')}.get(state,(state,) if state != 'plain' else ('raw',''))
            for noun in ('potatoes','potato'):
                for suffix in suffixes:
                    for item in store.search(db,(noun+' '+suffix).strip(),60,data_types=_GENERIC):
                        key = _potato_key(item['description'],state)
                        if key is not None and not item.get('discontinuedDate'):
                            rows[item['fdcId']] = (key,item)
            if rows:
                ordered = sorted(rows.values(),key=lambda entry: (entry[0],entry[1]['fdcId']))
                hits = ranked_results('potatoes',[_hit(item) for _,item in ordered],[],None,micro_ids)
                return [{**h,'provider':'usda','release':active.version,
                         'marketCountry':rows[int(h['sourceId'])][1].get('marketCountry')} for h in hits]
    except _INTERRUPTED:
        pass
    # Inspect the complete small, already indexed local snapshot before taking
    # fifteen: the ordinary records can all sit outside the singular's old cap.
    found = []
    try:
        index = no.catalogue()[2]
    except DomainError as exc:
        if exc.status != 503:
            raise
        raise DomainError('Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.',503) from exc
    for source_id, indexed_name, _, _, row in index:
        if not indexed_name.startswith('potato'):
            continue
        key = _potato_key(row['foodName'],state)
        if key is not None:
            found.append((key,source_id,row['foodName']))
    return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':source_id,'name':name}
            for _,source_id,name in sorted(found)[:15]]


def _rice_intent(q):
    # fold() preserves the Croatian d-with-stroke; list both spellings above.
    words=set(fold(q).split()); names={'rice','riza'}
    if not words & names or not words <= names | _RICE_STATE.keys() | _RICE_TYPE.keys():return None
    states={_RICE_STATE[x] for x in words & _RICE_STATE.keys()}
    if not states:return None
    kinds={_RICE_TYPE[x] for x in words & _RICE_TYPE.keys()}
    if len(states)!=1 or len(kinds)>1:return ('incompatible',None)
    return states.pop(),next(iter(kinds),None)

def _rice_label(name, state, kind):
    # USDA/Norway describe the main food in the first comma-delimited field:
    # "Rice noodles, dry" != "Rice, white, ..., dry".
    if fold(name.split(',')[0]) not in ('rice','wild rice'):return False
    label=fold(name)
    words=set(re.sub(r'\bpre boiled\b','parboiled',label).split())
    if kind and not words & ({'jasmine','jasmin'} if kind=='jasmine' else {kind}):return False
    dry=bool(words & _RAW)
    cooked=bool(words & {'cooked','boiled','simmered','steamed','prepared'})
    if state=='raw':return dry and not cooked and not words & {'parboiled','precooked','instant'}
    if state=='dry':return dry and not cooked
    return 'cooked' in words and not dry

def _state_rice(active, intent, micro_ids):
    state,kind=intent
    if state=='incompatible':return []
    labels=('raw','uncooked','dry','unprepared') if state in ('raw','dry') else ('cooked',)
    base=' '.join(s for s in ('rice',kind) if s)
    try:
        with closing(_generation_db(active)) as db:
            rows={}
            for suffix in labels:
                for r in store.search(db,base+' '+suffix,60,data_types=_GENERIC):
                    if not r.get('discontinuedDate') and _rice_label(r['description'],state,kind):
                        rows.setdefault(r['fdcId'],r)
            if rows:
                hits=ranked_results(base+' '+state,[_hit(v) for v in rows.values()],[],None,micro_ids)
                return [{**h,'provider':'usda','release':active.version,
                         'marketCountry':rows[int(h['sourceId'])].get('marketCountry')} for h in hits]
    except _INTERRUPTED:pass
    # Prefer the same labelled food from the local Norwegian snapshot when
    # unavailable in USDA. Keep no match truthful (no cooked-to-dry fallback).
    try:
        hits=no.search('rice '+('uncooked' if state in ('raw','dry') else 'cooked'))
    except DomainError as exc:
        if exc.status!=503:raise
        raise DomainError('Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.',503) from exc
    return [h for h in hits if _rice_label(h['name'],state,kind)]

# An exclusion restricts an ingredient; it does not turn a beverage or a dish
# containing that ingredient into a match. Only handle simple dairy intents.
# Retain brand/flavour/composite searches on the ordinary, qualified path.
_DAIRY_HEADS = {'milk', 'yogurt'}
_DAIRY_QUALIFIERS = {'plain', 'whole', 'semi', 'skim', 'skimmed', 'fat', 'low', 'reduced', 'nonfat', 'lowfat'}
_DAIRY_LABEL_WORDS = _DAIRY_QUALIFIERS | {
    'organic', 'pasteurized', 'pasteurised', 'homogenized', 'homogenised',
    'cow', 'cows', 's', 'uht', 'fresh', 'fluid', 'milkfat', 'fortified',
}
def _dairy_intent(excluded, requested):
    heads = requested & _DAIRY_HEADS
    if not excluded or len(heads) != 1:
        return None
    if any(w not in heads | _DAIRY_QUALIFIERS and not _PERCENT.fullmatch(w)
           for w in requested):
        return None
    return next(iter(heads))

def _whole_dairy(name, head, requested):
    # Match the publisher's whole product name, not merely its first clause.
    # An unasked infant formula, plant substitute, or drink *with* milk is
    # never promoted just because its label contains an absence claim.
    if head not in {_equiv(w) for w in no.normalize(name.split(',', 1)[0]).split()}:
        return False
    _, remainder = _label_exclusions(name, query=True)
    label = no.normalize(remainder)
    label = re.sub(r'\b(?:with )?(?:added )?vitamins? [ad](?: (?:and )?(?:vitamin )?[ad])?\b', ' ', label)
    words = {_equiv(w) for w in label.split()}
    approved = _DAIRY_LABEL_WORDS | ({'milk', 'yogurt'} if head == 'yogurt' else {'milk'})
    if any(w not in approved and not _PERCENT.fullmatch(w) for w in words):
        return False
    # "semi-skimmed" contains the token "skimmed" but is not skimmed milk.
    return not (bool(requested & {'skim', 'skimmed'}) and 'semi' not in requested and 'semi' in words)

def _qualified_dairy_norway(head, claims, requested, excluded):
    # Inspect the complete *pinned local* catalogue. Restricting after a
    # 15-result search can lose the real item. Match on the source's label,
    # never on a guessed nutrient value or an unverified label claim.
    matches = []
    for food_id, name, _, _, row in no.catalogue()[2]:
        label = row['foodName']
        if (any(x in name for x in (('yogurt', 'yoghurt') if head == 'yogurt' else (head,)))
                and _whole_dairy(label, head, requested)
                and _match({'dataType': 'Foundation', 'description': label},
                           claims, requested, excluded)):
            matches.append((len(name), name, food_id, label))
    return [{'provider': no.PROVIDER, 'release': no.RELEASE, 'sourceId': food_id,
             'name': label} for _, _, food_id, label in sorted(matches)[:15]]


def _complete_publisher_label(text):
    # Do NOT strip claim boundaries, decimal punctuation, accents, or modifier
    # order. For example "egg, free range" is not a declaration of egg-free.
    label = ' '.join(unicodedata.normalize('NFC', text).casefold().split())
    return re.sub(r'\s*([,;:()])\s*', r'\1', label)


def _literal_primary(key, record):
    return (_basis_ok(record) and not record.get('discontinuedDate') and
            key == _complete_publisher_label(record['description']))


def _exact_public_rows(query):
    key = no.normalize(query)
    literal = _complete_publisher_label(query)
    matches = [
        (source_id, row['foodName'])
        for source_id, indexed_name, _, _, row in no.catalogue()[2]
        if indexed_name == key and _complete_publisher_label(row['foodName']) == literal
    ]
    # Duplicate complete names, if present in a later edition, are separate
    # selectable records. Never silently pick one ID or merge their nutrients.
    return [{'provider': no.PROVIDER, 'release': no.RELEASE, 'sourceId': i, 'name': name}
            for i, name in sorted(matches)[:15]]


# Only translate complete food names, optionally with one explicit state.
# Unknown brands, percentages, exclusions and composite dishes keep the normal path.
# Case endings only apply to a complete known food phrase, never arbitrary labels.
# Only enumerate endings of established preparation adjectives. Do not stem
# user input or drop any extra word in the complete food expression.
_CASE_ENDINGS = ('u', 'og', 'oga', 'ih', 'im', 'ima', 'om', 'ome', 'omu', 'oj')
_FROZEN_CASE_FORMS = frozenset(base + ending for base in ('smrznut', 'zamrznut') for ending in _CASE_ENDINGS)
_PREPARATION_CASES = {base + ending: meaning for base, meaning in (
    ('kuhan', 'cooked'), ('sirov', 'raw'), ('nekuhan', 'uncooked'))
    for ending in _CASE_ENDINGS}
_HR_STATES = {
    **dict.fromkeys('kuhan kuhana kuhano kuhani kuhane kuhanog kuhanih kuhanu'.split(), 'cooked'),
    **dict.fromkeys('sirov sirova sirovo sirovi sirove sirovog sirovih sirovu'.split(), 'raw'),
    **dict.fromkeys('nekuhan nekuhana nekuhano nekuhani nekuhane'.split(), 'uncooked'),
    **dict.fromkeys('smrznut smrznuta smrznuto smrznuti smrznute zamrznut zamrznuta zamrznuto zamrznuti zamrznute'.split(), 'frozen'),
    **dict.fromkeys(_FROZEN_CASE_FORMS, 'frozen'),
    **_PREPARATION_CASES,
}


# Different publishers use different spellings or cuts for the same food.
_HR_VARIANTS = {
    'sour cherry': 'cherries sour', 'mandarin': 'tangerines mandarin',
    'chicken breast': 'breast chicken', 'raw chicken breast': 'breast chicken raw',
    'minced beef': 'ground beef', 'minced chicken': 'ground chicken', 'minced pork': 'ground pork',
    'milk beverage chocolate': 'chocolate milk', 'grcki jogurt': 'greek yogurt',
    'posni sir': 'low fat cottage cheese', 'chick peas': 'chickpeas',
    'flax seeds': 'linseeds', 'corn': 'sweet corn', 'rocket': 'arugula', 'horse radish': 'horseradish',
    'watermelon': 'water melon', 'aubergine': 'eggplant', 'prawns': 'shrimp',
    'sweet pepper': 'peppers sweet', 'red sweet pepper': 'peppers sweet red',
    'green sweet pepper': 'peppers sweet green', 'yellow sweet pepper': 'peppers sweet yellow',
    'onion': 'onions', 'red onion': 'onions red', 'cucumber': 'cucumbers',
}


def _food_subject(term, label):
    # A match solely in the ingredient list (e.g. cheese with onion) is insufficient.
    words = set(no.normalize(label).split())
    head = no.normalize(label.split(',', 1)[0]).split(' with ', 1)[0]
    target = set(term.split())
    if term == 'grcki jogurt':
        target = {'greek', 'yogurt'}
    elif term == 'posni sir':
        target = {'cottage', 'cheese'}
    subject = target - _RAW - _COOKED - {'frozen', 'free', 'low', 'fat', 'in', 'red', 'green', 'white', 'black'}
    if term in {'almonds', 'walnuts', 'hazelnuts', 'peanuts', 'chestnuts'} and head == 'nuts':
        subject.add('nuts')
    if 'sweet' in target and target & {'pepper', 'peppers'} and 'powder' in words:
        return False
    if term == 'cherry' and 'jam' in words:
        return False
    if term == 'mandarin':
        subject.add('tangerines')
    if term in {'gouda', 'edam', 'mozzarella', 'ricotta', 'parmesan', 'cheddar cheese'}:
        subject.add('cheese')
    if term == 'rocket' and no.normalize(label) == 'salad rocket raw':
        return True
    if term == 'paprika powder' and no.normalize(label) == 'sweet pepper paprika powder':
        return True
    publisher_heads = {'spring onion': 'scallion', 'kefir': 'milk', 'skyr': 'milk',
                       'salami': 'sausage', 'zucchini': 'squash', 'spaghetti': 'pasta'}
    if term in publisher_heads:
        subject.add(publisher_heads[term])
    if (term == 'butter' and 'chicken' in words or term == 'cinnamon' and 'roll' in words
            or term == 'milk chocolate' and 'hot' in words):
        return False
    if term in {'onion', 'onions', 'garlic', 'corn', 'apple', 'peas', 'cherry', 'water', 'coffee'}:
        if words & {'juice', 'starch', 'flakes', 'bread', 'powder', 'rings', 'sour', 'chick', 'whitener', 'cress'}:
            return False
    if not {_equiv(w) for w in head.split()} & {_equiv(w) for w in subject}:
        return False
    if words & ({'sandwich', 'cookies', 'cookie', 'cake', 'salad', 'soup', 'sauce', 'candy', 'paste',
                'chips', 'roe', 'formula', 'replacement'} - target) or 'ice cream' in no.normalize(label):
        return False
    if 'cod' in target and words & {'liver', 'oil'}:
        return False
    if 'minced' in target or 'ground' in target:
        return not words & ({'beef', 'pork', 'chicken'} - target)
    if 'milk' in target and 'milk chocolate' != term:
        return 'milk' in head.split() and not words & ({'cheese', 'chocolate', 'cocoa'} - target)
    if 'whey' in target and ('cheese' in words or term == 'whey' and 'protein' in words):
        return False
    if 'drink' in target and 'powder' in words:
        return False
    if 'creatine' in target and 'drink' in words:
        return False
    return True


def _greek_yogurt_food(label):
    # A Greek-yogurt dressing or frozen dessert is not the dairy staple.
    words = no.normalize(label).replace('yoghurt', 'yogurt').split()
    if not {'yogurt', 'greek'} <= set(words):
        return False
    if not words or (words[0] != 'yogurt' and words[:2] != ['greek', 'yogurt']):
        return False
    return not set(words) & {'dressing', 'sauce', 'dessert', 'ice', 'cookie', 'cookies',
                              'cake', 'candy', 'powder', 'bar', 'bars'}


def _croatian_results(active, term, micro_ids):
    hits = []
    for variant in (_HR_VARIANTS.get(term), term):
        if not variant:
            continue
        for hit in _ranked_generation(active, variant, micro_ids, subject=variant):
            if hit not in hits and _food_subject(variant, hit['name']):
                hits.append(hit)
    hits.sort(key=lambda hit: hit['provider'] != 'usda')
    return hits[:15]


def _croatian_name(q):
    key = no.normalize(q)
    if key in HR_FOODS:
        return HR_FOODS[key]
    if key in no.ALIASES:
        return None
    parts = key.split()
    if len(parts) >= 2:
        for state, noun in ((parts[0], parts[1:]), (parts[-1], parts[:-1])):
            noun_key = ' '.join(noun)
            term = HR_FOODS.get(noun_key)
            if term is None and state in _FROZEN_CASE_FORMS:
                # A genitive plural may coincide with the old dictionary's
                # nominative singular (jagoda) rather than an HR_FOODS key.
                alias = no.ALIASES.get(noun_key)
                if alias in _FROZEN_CROPS or alias == 'peas':
                    term = alias
            if term and state in _HR_STATES and not set(term.split()) & (_RAW | _COOKED | {'frozen'}):
                return term + ' ' + _HR_STATES[state]
    return None


# Restrict only complete names of already supported pantry foods. A product
# containing the requested ingredient is not a match for the ingredient itself.
# An explicitly qualified product search keeps all its own words and old route.
def _named_form(q):
    # The publisher uses this complete inverted label for plain cider vinegar.
    # Route it through the same eligibility check as the ordinary HR/EN names;
    # explicitly branded products or gummies keep their normal search.
    if _complete_publisher_label(q) == 'vinegar,apple cider':
        return 'apple cider vinegar', ('apple cider vinegar',)
    key = no.normalize(q)
    term = HR_FOODS.get(key, key)
    # Complete food names only. A drink or cake which contains the ingredient
    # is not an equivalent, but an explicitly requested drink or cake remains searchable.
    # A complete request for a raw egg names the whole food, not its separated
    # white or yolk. Leave explicit parts, brands and dishes on their own path.
    if key in {'raw egg','egg raw','raw eggs','eggs raw','whole raw egg','raw whole egg',
               'sirovo jaje','jaje sirovo','sirova jaja','jaja sirova','cijelo sirovo jaje'}:
        return 'raw whole egg', ('egg raw','eggs raw','egg uncooked')
    if term == 'white chocolate' or _complete_publisher_label(q) == 'chocolate,white':
        return 'white chocolate', ('white chocolate',)
    if term in {'pear juice', 'sok od kruske'}:
        return 'pear juice', ('pear juice',)
    if term == 'whey':
        return 'whey', ('whey',)
    if term in {'pistachio', 'pistachios', 'pistachio nut', 'pistachio nuts'}:
        return 'pistachios', ('pistachio',)
    if term == 'cocoa powder':
        return 'cocoa', ('cocoa powder',)
    if term in {'apple cider vinegar','balsamic vinegar','red wine vinegar','wine vinegar'}:
        return term, (term,)
    if term in {'rice milk','rice drink','rice beverage','rice based beverage'}:
        return 'rice milk', ('rice milk','rice drink','rice beverage','rice based beverage')
    if term in {'oat milk','oat drink','oat beverage','oat based beverage'}:
        return 'oat milk', ('oat milk','oat drink','oat beverage')
    if term in {'apple juice', 'orange juice', 'lemon juice', 'pineapple juice'}:
        return term, (term,)
    if term in {'skim milk', 'skimmed milk', 'nonfat milk', 'non fat milk'}:
        return 'skim milk', ('skim milk', 'nonfat milk', 'non fat milk')
    if term in {'semi skimmed milk', 'semiskimmed milk'}:
        return 'semi skimmed milk', ('semi skim milk', 'semiskimmed milk')
    if term in {'wholemeal pasta', 'wholewheat pasta', 'whole wheat pasta', 'whole grain pasta', 'wholegrain pasta'}:
        return 'wholemeal pasta', ('pasta whole','spaghetti whole','macaroni whole','penne whole','fusilli whole')
    return None

def _named_form_label(kind, label):
    words = no.normalize(label).split()
    if not words:
        return False
    tokens = set(words)
    if kind == 'raw whole egg':
        return (bool(tokens & {'egg','eggs'}) and bool(tokens & {'raw','uncooked'}) and
                tokens <= {'egg','eggs','whole','raw','uncooked','fresh','organic',
                           'chicken','hen','shell','large','medium','small','pasteurized','pasteurised',
                           'grade','a','aa','usda','commodity'})
    if kind == 'white chocolate':
        # Complete ordinary white-chocolate labels (including FDC's inverted
        # commodity format); don't match beverages, flavoured bars or toppings.
        head = words[1:] if words[0] in {'candies', 'candy'} else words
        return (head[:2] in (['chocolate','white'], ['white','chocolate']) and
                set(head) <= {'white','chocolate','plain','bar','bars','baking'})
    if kind == 'whey':
        return (words[0] == 'whey' and tokens <= {'whey','acid','sweet','fluid','liquid','plain','dry','dried','powder','organic'})
    if kind == 'pistachios':
        return (bool(tokens & {'pistachio','pistachios'}) and
                tokens <= {'nut','nuts','pistachio','pistachios','kernels','shelled','unshelled','raw','roasted','dry','salted','unsalted','with','without','salt','added','organic','plain'})
    if kind == 'cocoa':
        allowed = {'cocoa','cacao','powder','powders','dry','plain','unsweetened','natural','organic',
                   'processed','unprocessed','with','without','not','alkali','dutch','dutched',
                   'alkalized','alkalised','nonalkalized','nonalkalised','baking','fat','reduced','low'}
        return (words[0] in {'cocoa','cacao','natural','unsweetened','baking','organic','dutch'}
                and bool(tokens & {'cocoa','cacao'}) and bool(tokens & {'powder','powders'}) and tokens <= allowed)
    if kind.endswith(' juice'):
        fruit = kind.split()[0]
        if not (words[0] == fruit or words[0] == 'juice' or words[:2] == ['fruit','juice']):
            return False
        # A fruit drink, mixed juice or fruit canned in its juice is not pure
        # juice from this fruit. Allow ordinary source preparation descriptors.
        allowed = {fruit,'juice','fruit','raw','fresh','freshly','squeezed','pressed','cold','pasteurized','pasteurised',
                   'bottled','canned','chilled','frozen','reconstituted','concentrate','concentrated','from','not',
                   'unenriched','unsweetened','undiluted','strained','unfiltered','unspecified','pulp','with','without',
                   'no','added','calcium','vitamin','c','d','fortified','ascorbic','acid','and','organic'}
        return {fruit,'juice'} <= tokens and tokens <= allowed
    if kind.endswith(' vinegar'):
        head = no.normalize(label.split(',',1)[0])
        if head!='vinegar' and not head.endswith(' vinegar'):
            return False
        style = set(kind.split()) - {'vinegar'}
        if not style <= tokens or 'vinegar' not in tokens:
            return False
        return tokens <= style | {'vinegar','red','white','raw','organic','filtered','unfiltered','pasteurized','unpasteurized','aged','distilled'}
    if kind == 'rice milk':
        # The source calls this a rice beverage. Rice cooked in dairy milk is a
        # different food even though both words appear in its description.
        head = no.normalize(label.split(',', 1)[0])
        main = re.match(r'^rice (?:milk|(?:based )?(?:drink|beverage))\b', ' '.join(words))
        inverted = (head in {'milk','beverages','beverage','drink'}
                    and re.match(r'^(?:beverages?|milk|drink) rice\b', ' '.join(words)))
        return bool((main or inverted) and tokens <= {
            'milk','rice','based','drink','beverage','beverages','plain','unsweetened','original',
            'shelf','stable','organic','chilled','refrigerated','fortified','enriched','with',
            'added','calcium','vitamin','vitamins','a','d','b2','b12','and'})
    if kind == 'oat milk':
        head = no.normalize(label.split(',',1)[0])
        if not (head=='milk' or head.startswith(('oat ', 'beverage ', 'drink ')) or head=='beverages'):
            return False
        return ('oat' in tokens and bool(tokens & {'milk','beverage','drink','beverages'})
                and tokens <= {'milk','beverage','beverages','drink','oat','based','plain','unsweetened','original','shelf','stable','organic','chilled','refrigerated','fortified','enriched','with','added','calcium','vitamin','vitamins','a','d','b2','b12','and'})
    if kind == 'wholemeal pasta':
        # The whole-grain staple, not a jar of baby food, stuffed pasta or a ready meal.
        folded = ' '.join(words)
        whole = any(x in {'wholemeal','wholegrain','wholewheat'} for x in words) or bool(re.search(r'\bwhole (?:grain|wheat)\b', folded))
        shapes = {'pasta','spaghetti','macaroni','penne','fusilli'}
        allowed = shapes | {'whole','grain','wheat','wholemeal','wholegrain','wholewheat','dry','dried','raw','uncooked',
                   'unprepared','plain','fresh','cooked','boiled','with','without','salt','added','unsalted','organic'}
        return whole and bool(shapes & tokens) and tokens <= allowed
    # Milk fat classes are declarations, not deductions from nutrition numbers.
    # Semi-skimmed is not skimmed, nor necessarily equivalent to US "reduced fat".
    head = set(no.normalize(label.split(',',1)[0]).split())
    if ('milk' not in head or not head <= {'milk','fluid','skim','skimmed','semi','semiskimmed','non','fat','nonfat','fresh','organic','pasteurized','pasteurised'}):
        return False
    if tokens & {'powder','powdered','dry','evaporated','condensed','chocolate','cocoa','drink','formula','mix',
                 'cultured','buttermilk','almond','soy','soya','oat','goat','sheep','rice','coconut','cheese',
                 'yogurt','yoghurt','cream','dessert','coffee','ice','biscuit','cookie','bar','bars','flour','pudding','strawberry','raspberry','blueberry','flavoured','flavored'}:
        return False
    semi = 'semiskimmed' in tokens or (bool({'semi'} & tokens) and bool(tokens & {'skim','skimmed'}))
    return semi if kind == 'semi skimmed milk' else (not semi and (bool(tokens & {'skim','skimmed','nonfat'}) or 'non fat' in ' '.join(words)))

def _named_form_results(active, search, micro_ids):
    kind, queries = search
    try:
        rows = {}
        with closing(_generation_db(active)) as db:
            for term in queries:
                for types in (_GENERIC, None):
                    for row in store.search(db, term, 100, data_types=types,
                            accept_label=lambda label: _named_form_label(kind, label),
                            accept_record=lambda record: _basis_ok(record) and not record.get('discontinuedDate')):
                        rows.setdefault(row['fdcId'], row)
        if rows:
            hits = ranked_results(queries[0], [_hit(r) for r in rows.values()], [], None, micro_ids)
            return [{**h, 'provider':'usda', 'release':active.version,
                     'marketCountry':rows[int(h['sourceId'])].get('marketCountry')} for h in hits]
    except _INTERRUPTED:
        pass
    # Filter before the result limit so incidental mentions cannot hide the
    # actual food. Prefer short and unqualified descriptions, and keep source IDs.
    choices = [(len(name.split()), len(name), i, row['foodName'])
               for i, name, _, _, row in no.catalogue()[2] if _named_form_label(kind, row['foodName'])]
    return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':i,'name':label}
            for _, _, i, label in sorted(choices)[:15]]

def _generation_for_search(core):
    # Literal and Croatian synonym/state passes belong to one response. A
    # scheduled publisher switch must not mix two releases of the same FDC id.
    try:
        return refresh.read_active(_root(core))
    except _INTERRUPTED:
        return None


def _generation_db(active):
    if active is None:
        raise refresh.CatalogUnavailable('No local generation for this search')
    return store.open_readonly(active.db_path)


_RESOLVE_SEARCH_GENERATION = object()


def _search_ranked(core, q, micro_ids, *, subject=None, active=_RESOLVE_SEARCH_GENERATION):
    if active is _RESOLVE_SEARCH_GENERATION:
        active = _generation_for_search(core)
    return _ranked_generation(active, q, micro_ids, subject=subject)


def search(core, q, micro_ids):
    # Translate only these entire qualified dish names. The existing English
    # search then verifies the actual publisher label, including its exclusion.
    # Do not strip brands, additional ingredients, or unsupported qualifiers.
    q = {
        'cimet u prahu': 'ground cinnamon', 'bademov napitak': 'almond milk',
        'kakao s mlijekom': 'cocoa with milk', 'kakao bez mlijeka': 'cocoa without milk',
        'zobena kasa s mlijekom': 'oat porridge with milk',
        'zobena kasa bez soli': 'oat porridge without salt',
    }.get(no.normalize(q), q)
    active = _generation_for_search(core)
    named = _named_form(q)
    if named:
        return _named_form_results(active, named, micro_ids)
    translated = {
        'pileca prsa': 'chicken breast', 'pileci file': 'chicken breast',
        'chicken breast': 'chicken breast', 'chicken fillet': 'chicken breast',
        'sirova pileca prsa': 'raw chicken breast', 'sirovi pileci file': 'raw chicken breast',
        'raw chicken breast': 'raw chicken breast', 'raw chicken fillet': 'raw chicken breast',
    }.get(no.normalize(q)) or _croatian_name(q)
    # All unqualified spellings of this supported staple must use the same
    # USDA-first path and the same Norwegian fallback. Never discard an added
    # brand, fat percentage, flavour or exclusion to obtain a generic result.
    greek = no.normalize(q) in {'grcki jogurt', 'greek yogurt', 'greek yoghurt', 'yogurt greek', 'yoghurt greek'} or translated in {'grcki jogurt', 'yoghurt greek'}
    if translated or greek:
        literal = _complete_publisher_label(q)
        literal_hits = _ranked_generation(active, q, micro_ids)
        exact = [hit for hit in literal_hits
                 if _complete_publisher_label(hit['name']) == literal]
        # The canonical unaccented query already ran this exact lookup above.
        # Reuse only within this request, not across spellings or generations.
        related = (literal_hits if q == 'grcki jogurt' else
                   _ranked_generation(active, 'grcki jogurt', micro_ids)) if greek else (
                   _croatian_results(active, translated, micro_ids))
        return (exact + [hit for hit in related if hit not in exact])[:15]

    # The normal disconnected USDA-first path and all existing non-empty
    # ranking/filters stay authoritative. Some full publisher descriptions say
    # "fried without fat" or "pre-boiled, uncooked"; flexible token matching
    # deliberately rejects those combinations. Only a *complete* verified
    # publisher label may recover an otherwise empty search, never an alias,
    # brand, approximate exclusion or a partial name.
    hits = _search_ranked(core, q, micro_ids, active=active)
    if hits:
        return hits
    try:
        return _exact_public_rows(q)
    except DomainError as exc:
        if exc.status != 503:
            raise
        # The previous route was legitimately empty (e.g. incompatible terms).
        # Do not advertise a new dependency on the fallback for that outcome.
        return hits


# Only these complete queries identify a plain egg part. Never stem a brand,
# compound dish, negative claim or arbitrary plural. Source labels and IDs stay intact.
_EGG_PART_QUERY = re.compile(r'(?:(raw|uncooked|boiled|cooked) )?egg (whites?|yolks?)(?: (raw|uncooked|boiled|cooked))?')
_EGG_DESCRIPTORS = frozenset('raw uncooked fresh boiled cooked hard soft poached steamed frozen liquid pasteurized pasteurised dried dehydrated powdered'.split())

def _egg_part_intent(query):
    match = _EGG_PART_QUERY.fullmatch(no.normalize(query))
    if not match or (match[1] and match[3]):
        return None
    return match[2].removesuffix('s'), match[1] or match[3]

def _egg_part_matches(name, intent):
    part, state = intent
    words = name.split()
    while words and words[0] in ('liquid', 'pasteurized', 'pasteurised', 'frozen'):
        words = words[1:]
    if len(words) < 2 or words[0] not in ('egg','eggs') or words[1] not in (part,part+'s'):
        return False
    tail = set(words[2:])
    if not tail <= _EGG_DESCRIPTORS:
        return False
    raw = bool(tail & {'raw','uncooked'})
    cooked = bool(tail & {'boiled','cooked','poached','steamed'})
    if raw and cooked:
        return False
    if state in ('raw','uncooked'):return raw
    if state == 'boiled':return 'boiled' in tail
    if state == 'cooked':return cooked
    return True



# Only "frozen + known produce noun" selects a plain ingredient. Full dish,
# brand, exclusion, size and other state queries retain their existing contract.
# Single-noun frozen produce declarations from the local publisher. This
# grammar is intentionally closed: a multi-ingredient blend, brand, weight or
# qualified preparation is never reduced to one of these nouns.
_FROZEN_CROPS = {
    **no._PRODUCE_FORMS, 'broccoli':'broccoli', 'spinach':'spinach',
    'cauliflower':'cauliflower', 'cauliflowers':'cauliflower', 'kale':'kale',
    'leek':'leek', 'leeks':'leek', 'mango':'mango', 'mangos':'mango',
    'mangoes':'mango', 'pineapple':'pineapple', 'pineapples':'pineapple',
    'pomegranate':'pomegranate', 'pomegranates':'pomegranate',
    'brussel sprouts':'brussels sprouts', 'brussels sprouts':'brussels sprouts',
}
# Croatian query vocabulary is kept separate from publisher label vocabulary.
_FROZEN_CROP_HR = {'cvjetaca':'cauliflower','karfiol':'cauliflower','kelj':'kale',
                   'poriluk':'leek','ananas':'pineapple','nar':'pomegranate',
                   'prokulica':'brussels sprouts','prokulice':'brussels sprouts'}
_FROZEN_DESCRIPTORS = frozenset(
    'frozen whole plain fresh raw uncooked unprepared unsweetened imported '
    'norwegian domestic organic chopped sliced diced cut baby spears florets '
    'floret cuts pieces halves leaf leaves or individually quick '
    'quickly deep iqf wild cultivated pitted shelled grated crinkle'.split()
)

def _frozen_terms(words):
    # The USDA and Norwegian declarations use both spellings of the same
    # compound noun. Bind the adjacent phrase only, never discard qualifiers.
    return re.findall(r'brussels? sprouts(?= |$)|[^ ]+', ' '.join(words))


def _frozen_crop(words):
    words = _frozen_terms(words)
    if len(words) == 2:
        # query_words already handles established noun aliases. The remaining
        # gendered forms only have meaning alongside an exact new crop noun.
        words = [_FROZEN_CROP_HR.get(w,w) for w in words]
        if any(w in _FROZEN_CROPS for w in words):
            words = ['frozen' if w in {'smrznuta','smrznut','zamrznut','zamrznuta','zamrznuto','zamrznute','zamrznuti'} else w for w in words]
    if len(words) != 2 or words.count('frozen') != 1:
        return None
    return _FROZEN_CROPS.get(next(word for word in words if word != 'frozen'))

def _plain_frozen_name(name, crop):
    words = _frozen_terms(no.normalize(name).split())
    if 'frozen' not in words:
        return False
    # Positive descriptors only. "Carrot cake", "spinach pie", sweetened
    # preparations, juices and mixed vegetables aren't plain frozen produce.
    return (any(_FROZEN_CROPS.get(w) == crop for w in words)
            and all(_FROZEN_CROPS.get(w) == crop or w in _FROZEN_DESCRIPTORS for w in words))

def _whole_frozen(active, q, crop, micro_ids):
    try:
        rows = {}
        with closing(_generation_db(active)) as db:
            for spelling, noun in _FROZEN_CROPS.items():
                if noun != crop:
                    continue
                base = spelling + ' frozen'
                for query in (base, base+' unprepared', base+' unsweetened'):
                    for types in (_GENERIC, None):
                        for food in store.search(db,query,60,data_types=types):
                            if (_basis_ok(food) and not food.get('discontinuedDate')
                                    and _plain_frozen_name(food['description'], crop)):
                                rows[food['fdcId']] = food
        if rows:
            hits = ranked_results(q, [_hit(v) for v in rows.values()], [], None, micro_ids)
            return [{**h,'provider':'usda','release':active.version,
                     'marketCountry':rows[int(h['sourceId'])].get('marketCountry')} for h in hits]
    except _INTERRUPTED:
        pass
    # Prefer the same food from another source to an unrelated prepared food
    # from the primary source. Keep every provider's declaration separate.
    try:
        options = [(i, row['foodName'], name) for i,name,_,_,row in no.catalogue()[2]
                   if 'frozen' in name and _plain_frozen_name(name, crop)]
    except DomainError as exc:
        if exc.status != 503:raise
        raise DomainError('Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.',503) from exc
    options.sort(key=lambda t:(len(t[2].split()),len(t[2]),t[0]))
    return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':i,'name':label}
            for i,label,_ in options[:15]]


def _ranked_generation(active,q,micro_ids, *, subject=None):
    crop = _frozen_crop(no.query_words(q))
    if crop:return _whole_frozen(active, q, crop, micro_ids)
    egg_part = _egg_part_intent(q)
    produce = no.produce_intent(no.query_words(q))
    potato = _potato_intent(q)
    if potato is not None:
        return _ordinary_potatoes(active, potato, micro_ids)
    original_label = _complete_publisher_label(q)
    legume=_legume_intent(q)
    rice=_rice_intent(q)
    if rice:return _state_rice(active,rice,micro_ids)
    q,lean=_fat_intent(q)
    form=bool(_ROLLED_PHRASE.search(q))
    rolled=_rolled_intent(q)
    excluded,positive=_label_exclusions(rolled or q,query=True)
    claims,words,requested=_words(positive if excluded else (rolled or q))
    dairy = _dairy_intent(excluded, requested) if not claims else None
    term,staple=(q,None) if form else search_terms(q)
    oil=no.whole_oil_intent(no.query_words(q))
    plain,known_plain = _plain_group(q) if not form and not staple and not excluded and not claims else ((),False)
    grain=_grain_intent(q)
    if grain:plain,known_plain=(grain[0],),True
    grain_state=grain[1] if grain else None
    queries=[]
    # FTS only narrows the pool. Recheck all user-specified qualifiers on the source
    # name, never infer a percentage, cooking state, sugar claim or brand from macros.
    english=' '.join(_equiv(w) for w in words if not _PERCENT.fullmatch(w))
    # Search both publisher English and literal brand wording, e.g. brand + Croatian commodity.
    variants=[' '.join([english, *sorted(excluded), qualifier]) for qualifier in ('free','without','no')] if excluded else []
    if rolled:
        variants.extend([english+' rolled',english+' old fashioned',english+' flakes'])
        if requested & (_RAW|_COOKED):
            # The index matches exact words, not cooking-state synonyms. Fetch
            # whole-grain candidates, then enforce the original state in _match.
            neutral=' '.join(_equiv(w) for w in words if w not in _RAW|_COOKED)
            if neutral:variants.extend([neutral+' rolled',neutral+' flakes',neutral+' old fashioned'])
    if egg_part:
        # FTS only proposes candidates; both number forms are verified against
        # their source's primary ingredient before the result limit is applied.
        part, state = egg_part
        variants.extend(['egg '+part, 'egg '+part+'s'])
        if state:variants.extend(['egg '+part+' '+state,'egg '+part+'s '+state])
    if legume:
        variants.extend(_legume_queries(legume))
    for s in (*variants,english,term,staple[0] if staple else ''):
        if s and s not in queries:queries.append(s)
    if 'cooked' in words and english:
        queries.extend([english.replace('cooked','boiled'),english.replace('cooked','fried')])
    if 'raw' in words and english:queries.append(english.replace('raw','uncooked'))
    try:
        with closing(_generation_db(active)) as db:
            if plain:
                primary=_plain_usda(db,plain,lean,grain_state)
                if produce:
                    primary={i:r for i,r in primary.items() if no.produce_rank(r['description'],produce)}
                if subject:
                    primary = {i: row for i, row in primary.items() if _food_subject(subject, row['description'])}
                if primary:
                    def order(food):
                        name=no.normalize(food['description'])
                        return (name not in plain,not set(name.split()) & {'raw','fresh','plain','dry','whole'})
                    items=sorted(primary.values(),key=order)
                    hits=ranked_results(term,[_hit(v) for v in items],[],None,micro_ids)
                    return [{**h,'provider':'usda','release':active.version,
                             'marketCountry':primary[int(h['sourceId'])].get('marketCountry')} for h in hits]
                if known_plain:
                    fallback=_plain_norway(q,plain,lean,grain_state)
                    if fallback or plain[0] in _PLAIN_GRAINS:return fallback
            rows={}
            exact_primary=set()
            for query in queries:
                matches=store.search(db,query,60)
                generic_term=not excluded and not claims and len(requested)==1 and (no.normalize(q) in no.ALIASES or requested=={'honey'})
                if egg_part or oil or staple or generic_term or requested & {'cooked','raw','uncooked','boiled'}:
                    matches=store.search(db,query,30,data_types=_GENERIC)+matches
                for food in matches:
                    if egg_part:
                        if (_basis_ok(food) and not food.get('discontinuedDate') and
                                _egg_part_matches(no.normalize(food['description']),egg_part)):
                            rows.setdefault(food['fdcId'],food)
                        continue
                    if legume:
                        if _basis_ok(food) and not food.get('discontinuedDate') and _legume_label(food['description'],legume):
                            rows.setdefault(food['fdcId'],food)
                        continue
                    if claims or excluded:
                        # Some commercial names begin with the manufacturer's
                        # name. A marketing name is not a declaration that the
                        # product has no sugar, no added sugar or no allergens.
                        product_label = _label_without_mark(food)
                        if (not claims <= no.publisher_sugar_claims(product_label,_claims_text) or
                            not excluded <= _label_exclusions(product_label)[0]):
                            continue
                    if oil and not no.whole_oil_label(food["description"],oil,(food.get("brandName"),food.get("brandOwner"))):continue
                    if dairy and not _whole_dairy(_label_without_mark(food), dairy, requested):continue
                    if form and _exact_named_food(q, food['description']) and _basis_ok(food) and not food.get('discontinuedDate'):
                        rows.setdefault(food['fdcId'],food)
                        continue
                    if rolled and not _is_rolled_product(food):continue
                    if lean and not _qualifies(_label_without_mark(food),lean):continue
                    # A compound full source name may correctly include terms
                    # that would conflict in an approximate match. Keep the
                    # normal staple, oil, lean, dairy and rolled-product guards.
                    if not staple and not plain and not form and _literal_primary(original_label,food):
                        exact_primary.add(food['fdcId'])
                        rows.setdefault(food['fdcId'],food)
                        continue
                    if _match(food,claims,requested,excluded) or (staple and not excluded and food['dataType'] in _GENERIC and staple[1].fullmatch(fold(food['description']))):
                        rows.setdefault(food['fdcId'],food)
            words_only=set(requested)-(_COOKED|_RAW)
            boiled_egg = fold(q) in {'kuhano jaje','kuhana jaja','boiled egg','hard boiled egg','egg boiled','cooked egg'}
            if boiled_egg:
                # A cooked egg is not egg noodles, egg substitute, or pastry. Prefer boiled.
                whole={i:r for i,r in rows.items() if r['dataType'] in _GENERIC and
                       _equiv(no.normalize(r['description']).split()[0])=='egg' and
                       not {'substitute','substitutes','noodles','dried','white','whites','yolk','yolks'} & set(no.normalize(r['description']).split())}
                boiled={i:r for i,r in whole.items() if 'boiled' in no.normalize(r['description']).split()}
                rows=boiled or (whole if fold(q)=='cooked egg' else {})
            elif not legume and not form and not excluded and len(words_only)==1 and (requested & (_COOKED|_RAW) or no.normalize(q) in no.ALIASES or words_only=={'honey'}):
                # If explicitly seeking a generic ingredient, insist on its food noun in the
                # publisher's main label rather than a flavour/ingredient in another product.
                wanted=next(iter(words_only))
                whole={i:r for i,r in rows.items() if r['dataType'] in _GENERIC and
                       wanted in {_equiv(w) for w in no.normalize(r['description'].split(',')[0]).split()}}
                exact={i:r for i,r in whole.items() if no.normalize(r['description'])==wanted}
                if whole:rows=exact or whole
                elif not staple:rows={}
            if staple:
                # A plain commodity shouldn't turn into a branded candy etc. just because its
                # label mentions the commodity. Use primary generic hits or the Norwegian table.
                rows={i:r for i,r in rows.items() if r['dataType'] in _GENERIC}
                # Whole unqualified foods ('egg', 'salt', ...) require a matching source name.
                # This prevents 'egg substitute' or 'salt pork' taking precedence over table staples.
                if rows:
                    pattern=staple[1]
                    precise={i:r for i,r in rows.items() if fold(r['description'])==fold(term) or pattern.fullmatch(fold(r['description']))}
                    if precise:rows=precise
                    else:
                        head=next((x for x in (_equiv(w) for w in reversed(no.normalize(term).split())) if x not in _COOKED|_RAW|{'whole','white','black','granulated'}),_equiv(no.normalize(term).split()[0]))
                        rows={i:r for i,r in rows.items() if _equiv(no.normalize(r['description'].split(',')[0]).split()[0])==head
                              and not {'substitute','substitutes','candies','candy','powder'} & set(no.normalize(r['description']).split())}
            if staple and term == 'greek yogurt':
                rows={i:r for i,r in rows.items() if _greek_yogurt_food(r['description'])}
            if produce:
                # A descriptive match ('Carrot juice, raw') is not a raw carrot.
                # If only derivatives exist in USDA, use the local public fallback.
                rows={i:r for i,r in rows.items() if r['dataType'] in _GENERIC and no.produce_rank(r['description'],produce)}
            # Reject secondary ingredients before the limit and local catalogue fallback.
            if subject:
                rows = {i: row for i, row in rows.items() if _food_subject(subject, row['description'])}
            if rows:
                candidates=list(rows.values())
                if form:
                    # Rank complete publisher identities before the 15-result cap.
                    candidates.sort(key=lambda item:not _exact_named_food(q,item['description']))
                elif exact_primary:
                    candidates.sort(key=lambda item:item['fdcId'] not in exact_primary)
                hits=ranked_results(term,[_hit(v) for v in candidates],[],staple,micro_ids)
                return [{**h,'provider':'usda','release':active.version,
                    'marketCountry':rows[int(h['sourceId'])].get('marketCountry')} for h in hits]
    except _INTERRUPTED:
        pass
    # Never discard unknown words (especially a brand) to manufacture a generic substitute.
    # Require publisher wording for non-staple tokens; keywords are okay for expressly known staples.
    if plain and known_plain:
        fallback=_plain_norway(q,plain,lean,grain_state)
        if fallback or plain[0] in _PLAIN_GRAINS:return fallback
    if not requested and not claims and not excluded:return []
    try:
        if egg_part:
            # Search only this publisher here: don't combine its nutrients or
            # IDs with the USDA generation already tried above.
            found = [(source_id,row['foodName'],name)
                     for source_id,name,_,_,row in no.catalogue()[2]
                     if _egg_part_matches(name,egg_part)]
            found.sort(key=lambda t: ('raw' not in t[2].split(),len(t[2]),t[2],t[0]))
            return [{'provider':no.PROVIDER,'release':no.RELEASE,'sourceId':i,'name':label}
                    for i,label,_ in found[:15]]
        if legume:
            return _legume_snapshot(q,legume)
        if form:
            direct=_rolled_snapshot(q,rolled,claims,requested,excluded)
            if direct or rolled:return direct
        if dairy:
            return _qualified_dairy_norway(dairy, claims, requested, excluded)
        hits=no.search(_claims_text(q) if re.search(r'\b(zero|0)\s+(g\s+)?(added\s+)?sugars?\b',q,re.I) else q)
    except DomainError as exc:
        if exc.status!=503:raise
        raise DomainError('Pretraga namirnica trenutno nije dostupna. Mozes nastaviti rucnim unosom.',503) from exc
    if rolled:hits=[h for h in hits if _is_rolled_product({'description':h['name']})]
    if lean:hits=[h for h in hits if _qualifies(h['name'],lean)]
    if not excluded and not claims and requested=={'honey'}:
        return [h for h in hits if no.normalize(h['name'])=='honey']
    if excluded:
        # Do not let a preferred staple or a brand silently supply a missing qualifier.
        return [h for h in hits if _match({'dataType':'Foundation','description':h['name']},claims,requested,excluded)]
    if staple and term == 'greek yogurt':return [h for h in hits if _greek_yogurt_food(h['name'])]
    if staple or ' '.join(sorted(words)) in no.PREFERRED:return hits
    return [h for h in hits if _match({'dataType':'Foundation','description':h['name']},claims,requested)]


def preview(core,food_id,version,from_usda):
    try:
        active=refresh.read_active(_root(core))
        if active.version!=version:raise DomainError('Katalog je osvjezen. Ponovi pretragu prije odabira.',409)
        with closing(store.open_readonly(active.db_path)) as db:
            row=store.get_food(db,food_id)
    except DomainError:
        raise
    except _INTERRUPTED as exc:
        raise DomainError('Lokalna deklaracija nije dostupna. Ponovi pretragu.',503) from exc
    if not row:raise DomainError('Zapis nije pronaden u lokalnom katalogu.',404)
    if not _basis_ok(row):raise DomainError('Za ovaj zapis nije potvrdena osnovica na 100 g.',422)
    try:
        food=from_usda(row,food_id,'label')
        meta=food.nutritionData.usda
        meta.catalogVersion=version
        meta.catalogRelease=row['_catalogRelease']
        meta.brand=row.get('brandName') or row.get('brandOwner') or None
        meta.marketCountry=row.get('marketCountry') or None
        meta.gtinUpc=row.get('gtinUpc') or None
        return {**food.model_dump(mode='json'),'provider':'usda','release':version}
    except (AttributeError,KeyError,TypeError,ValueError,ArithmeticError) as exc:
        raise DomainError('Zapis ne sadrzi upotrebljivu deklaraciju.',422) from exc
