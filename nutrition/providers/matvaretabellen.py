"""Read the pinned 2026 official food catalogue locally, without network I/O."""
from decimal import Decimal
from functools import lru_cache
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import unicodedata
from threading import Lock
from urllib.parse import urlsplit

from .. import models as m
from ..repository import DomainError

RELEASE = '2026'
SOURCE = 'Matvaretabellen 2026 – /100 g'
PROVIDER = 'matvaretabellen'
DATA = Path(__file__).resolve().parents[1] / 'data/matvaretabellen-2026'
SHA = {'foods': '89b8f5f494a79731bf7d8d98065ee66c55263ccdbb519e7c87941218be6c948d',
       'nutrients': '15a95f0ebd0682daa293685203dad9aaa28b07df4e9b943ca03269161fbefd91'}
FOOD_ID = re.compile(r'^\d{2}\.\d{3}$')
MACROS = {'Fett':'fat','Protein':'protein','Karbo':'carbs','Fiber':'fiber','Mono+Di':'sugars',
          'Sukker':'addedSugars','Mettet':'saturatedFat'}
# Only documented, equivalent units/forms. Other observations remain under their original IDs/units.
MICROS = {
    'Ca':('Kalcij','mg'), 'Fe':('Zeljezo','mg'), 'Na':('Natrij','mg'), 'K':('Kalij','mg'),
    'Mg':('Magnezij','mg'), 'Zn':('Cink','mg'), 'Cu':('Bakar','mg'), 'P':('Fosfor','mg'),
    'Se':('Selen','ug'), 'I':('Jod','ug'), 'Vit B1':('Vitamin B1 (tiamin)','mg'),
    'Vit B2':('Vitamin B2 (riboflavin)','mg'), 'Niacin':('Vitamin B3 (niacin)','mg'),
    'NIAEQ':('Niacinski ekvivalenti','mg'), 'Vit B6':('Vitamin B6','mg'),
    'Folat':('Folat (ukupno)','ug'), 'Vit B12':('Vitamin B12','ug'), 'Vit C':('Vitamin C','mg'),
    'Vit D':('Vitamin D','ug'),
}
# Phrase/term aliases are an index improvement, not replacements of source food records.
ALIASES = {
    'kuhinjska sol':'table salt','sol':'salt','morska sol':'sea salt','jodirana sol':'iodized salt',
    'bijeli secer':'white sugar','secer':'sugar','brokula':'broccoli','spinat':'spinach',
    'jagoda':'strawberries','punomasno mlijeko':'whole milk','crni papar':'black pepper',
    'bijela riza':'white rice','kuhana bijela riza':'white rice cooked','psenicno brasno':'wheat flour',
    'ovsene pahuljice':'oatmeal','zobene':'oatmeal','kuhano jaje':'cooked egg','sirovo jaje':'egg raw',
    'naranca':'orange','narance':'oranges','med':'honey','kikiriki maslac':'peanut butter',
    'maslac od kikirikija':'peanut butter',
    'zobene pahuljice':'oatmeal','zobena kasa':'oat porridge','zobena kasa kuhana':'oat porridge',
    'rolled oats':'oatmeal','oat flakes':'oatmeal','grcki jogurt':'yoghurt greek',
    'pileca prsa':'chicken fillet','pileci file':'chicken fillet','chicken breast':'chicken fillet',
    'maslinovo ulje':'oil olive','posni sir':'cottage cheese','svjezi sir':'cottage cheese',
    'jaje':'egg','jaja':'egg','jajeta':'egg','banane':'banana','borovnice':'blueberries',
    'jagode':'strawberries','maline':'raspberries','jabuka':'apple','jabuke':'apple','kruska':'pear',
    'mlijeko':'milk','jogurt':'yoghurt','sir':'cheese','piletina':'chicken','puretina':'turkey',
    'losos':'salmon','tuna':'tuna','krumpir':'potatoes','rajcica':'tomatoes','rajcice':'tomatoes',
    'mrkva':'carrot','tjestenina':'pasta','riza':'rice','leca':'lentils','grah':'beans',
    'slanutak':'chick peas','grozde':'grapes','grozdice':'raisins','zob':'oat','kikiriki':'peanuts','orasima':'walnuts','orasi':'walnuts',
    'bademi':'almonds','brasno':'flour','maslac':'butter','maslinovo':'olive','ulje':'oil',
    'kuhano':'cooked','kuhana':'cooked','kuhani':'cooked','sirovo':'raw','sirova':'raw','sirovi':'raw',
    'smrznuto':'frozen','smrznute':'frozen','smrznuti':'frozen','suseno':'dried','susene':'dried',
}
PREFERRED = {'salt':('12.022','12.025'), 'salt table':('12.022','12.025'),
             'sugar':('09.002',), 'broccoli':('06.748','06.725'), 'broccoli raw':('06.748',),
             'rice':('05.212','05.289'), 'rice white':('05.212','05.289'), 'chicken':('03.292','03.205'),
             'apple':('06.758','06.757'), 'grapes':('06.528','06.756'), 'oat':('05.004','05.528'),
             'oatmeal':('05.004','05.528'), 'egg':('02.001','02.026'),
             'egg raw':('02.001',), 'cooked egg':('02.026',), 'banana':('06.525','06.225'),
             'chicken fillet':('03.205','03.418'), 'chicken raw':('03.292','03.205'),
             'raw rice':('05.212',), 'raw rice white':('05.212',), 'pasta raw':('05.016',)}


# Preserve explicit label percentages as whole values, not unordered search words.
# Otherwise "mlijeko 0,1 %" and "milk 1.0%" both become {"milk","0","1"}.
# Range labels remain distinct from exact declarations.
_PERCENT = re.compile(r'(?<![\w.,])(?:(<=|>=|[<>≤≥]|\bless\s+than|\bmore\s+than|\bat\s+least|\bat\s+most)\s*)?(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?\s*(?:vol\s*-\s*)?%')

def _percent_word(match):
    def canonical(number):
        whole, _, frac = number.replace(',', '.').partition('.')
        frac = frac.rstrip('0')
        return (whole.lstrip('0') or '0') + ('d' + frac if frac else '')
    op, first, second = match.groups()
    operator = {'<':'lt','less than':'lt','>':'gt','more than':'gt','<=':'le','≤':'le','at most':'le',
                '>=':'ge','≥':'ge','at least':'ge'}.get(' '.join((op or '').split()), '')
    return ' pct' + operator + canonical(first) + ('to' + canonical(second) if second else '') + 'z '

def normalize(value):
    value = _PERCENT.sub(_percent_word, value.casefold())
    ascii_value = ''.join(x for x in unicodedata.normalize('NFKD', value.casefold().replace("đ","d")) if not unicodedata.combining(x))
    return ' '.join(re.findall(r'[a-z0-9]+', ascii_value))


# Closed food-name vocabulary, not a general stemmer: never strip an s from
# arbitrary product names, brands, dietary claims or percentage qualifiers.
_PRODUCE_FORMS = {
    form: singular
    for singular, plural in (
        ('apple', 'apples'), ('apricot', 'apricots'), ('aubergine', 'aubergines'),
        ('avocado', 'avocados'), ('banana', 'bananas'), ('blackberry', 'blackberries'),
        ('blueberry', 'blueberries'), ('carrot', 'carrots'), ('cherry', 'cherries'),
        ('cucumber', 'cucumbers'), ('grape', 'grapes'), ('lemon', 'lemons'),
        ('lime', 'limes'), ('onion', 'onions'), ('orange', 'oranges'),
        ('peach', 'peaches'), ('pear', 'pears'), ('plum', 'plums'),
        ('raspberry', 'raspberries'), ('strawberry', 'strawberries'),
        ('tomato', 'tomatoes'),
    )
    for form in (singular, plural)
}

def produce_intent(words):
    # Only an unqualified ordinary food, optionally raw. Never match explicit
    # juices, soups, varieties, brands, dried/canned states or wording claims here.
    noun = [w for w in words if w in _PRODUCE_FORMS]
    if len(noun) != 1 or len(words) not in (1, 2):
        return None
    other = [w for w in words if w not in _PRODUCE_FORMS]
    if other and other[0] not in ('raw', 'uncooked'):
        return None
    return _PRODUCE_FORMS[noun[0]], bool(other)

_PROCESSED_FORM = frozenset('juice juices nectar drinks drink puree purée powder starch flour crisps chips cake candy bread soup sauce ketchup snack snacks bar bars salad mix mixed mixture pie'.split())

def produce_rank(name, intent):
    if not intent:
        return 0
    noun, needs_raw = intent
    head = normalize(name.split(',', 1)[0])
    if _PRODUCE_FORMS.get(head) != noun:
        return 0
    words = set(normalize(name).split())
    if words & _PROCESSED_FORM:
        return 0
    raw = bool(words & {'raw', 'uncooked'}) and not words & {'cooked', 'canned', 'boiled', 'dried', 'frozen', 'fried'}
    return 3 if raw or words == {head} and not needs_raw else (0 if needs_raw else 1)

def query_words(term):
    cleaned=normalize(term)
    for phrase in sorted((p for p in ALIASES if ' ' in p),key=len,reverse=True):
        cleaned=re.sub(r'(?<!\S)'+phrase+r'(?!\S)',ALIASES[phrase],cleaned)
    tokens=cleaned.split()
    # Additional Croatian gender/number forms only next to an already known
    # Croatian food noun. Never drop a brand, claim, second state or ingredient.
    if len(tokens)==2:
        for i,word in enumerate(tokens):
            companion=ALIASES.get(tokens[1-i])
            if companion and companion not in {'frozen','raw','cooked','dried'}:
                tokens[i]={'smrznuta':'frozen','smrznut':'frozen','sirove':'raw'}.get(word,word)
    words=[ALIASES.get(w,w) for w in tokens]
    return ' '.join(words).split()


def _document(topic):
    # Bound size before parsing and require the precise pinned uncompressed bytes.
    try:
        with gzip.open(DATA/(topic+'.en.json.gz'), 'rb') as f:
            raw=f.read(15_000_001)
        if len(raw)>15_000_000 or sha256(raw).hexdigest()!=SHA[topic]:
            raise ValueError('Snapshot seal mismatch')
        doc=json.loads(raw,parse_float=Decimal)
        if doc['locale']!='en' or not isinstance(doc[topic],list):
            raise ValueError('Invalid snapshot schema')
        return doc[topic]
    except (OSError, EOFError, KeyError, TypeError, ValueError) as exc:
        raise DomainError('Lokalna tablica namirnica nije dostupna.',503) from exc


_load_lock = Lock()

def catalogue():
    # The first concurrent failover must not parse several copies of the annual snapshot.
    with _load_lock:
        return _catalogue()

@lru_cache(maxsize=1)
def _catalogue():
    foods=_document('foods')
    definitions={row['nutrientId']:row for row in _document('nutrients')}
    by_id={x['foodId'].strip():x for x in foods}
    if len(foods)!=2121 or len(by_id)!=2121 or any(not FOOD_ID.fullmatch(i) for i in by_id):
        raise DomainError('Lokalna tablica namirnica nije dostupna.',503)
    index=[]
    for row in foods:
        name=normalize(row['foodName'])
        aliases=' '.join(row.get('searchKeywords') or [])
        terms=set((name+' '+normalize(aliases)).split())
        # Keep original searchable terms and add only verified singular/plural equivalents.
        terms.update(_PRODUCE_FORMS[w] for w in tuple(terms) if w in _PRODUCE_FORMS)
        index.append((row['foodId'].strip(),name,terms,_negative_name_words(row['foodName']),row))
    return by_id,definitions,index


# Match explicit absence on the publisher's name, not a medical/allergen inference.
# E.g. do not offer 'Noodles, wheat, without egg, cooked' for 'kuhano jaje'.
def _negative_name_words(name):
    groups=re.findall(r'\b(?:without|free from|free of)\s+([^,;().]+?)(?=,|;|[().]|\s+(?:with|containing)\s+|$)',name.casefold())
    groups+=re.findall(r'\b([a-z]+)[ -]free\b',name.casefold())
    return {word for group in groups for word in normalize(group).split()}


# Distinguish an explicit "sugar free" label from "without added sugar".
# Token overlap (notably "gluten-free, without added sugar") proves neither.
# Match declared wording only: there is no inference from the nutrient values.
_SUGAR_CLAIMS = (
    ('no_added', re.compile(r'\b(?:without (?:any )?added sugars?|no added sugars?|no sugars? added|free (?:of|from) added sugars?|bez dodan(?:og|oga) secera|bez dodanih secera)\b')),
    ('sugar_free', re.compile(r'\b(?:sugars? free|free (?:of|from) sugars?|without sugars?|bez secera)\b')),
    # Keep the publisher's shorter 'no sugar' wording separate: the 4-korn
    # record lists total sugars and does not explicitly use 'sugar free'.
    ('no_sugar_wording', re.compile(r'\bno sugars?\b')),
    ('added', re.compile(r'\b(?:(?:with )?added sugars?|sugars? added|(?:s|sa) dodanim secerom)\b')),
)


# A publisher can *deny* a claim in a product description, or make it
# only about a named added ingredient ("with sugar-free syrup"). Matching
# the lexical phrase alone then gives the opposite of the requested food.
# Evaluate clauses before normalization erases punctuation; retain the
# existing distinction between "sugar free" and "no added sugar".
def publisher_sugar_claims(label, normalizer=normalize):
    yes, denied = set(), set()
    for clause in re.split(r"[,;:!?()|.]|\b(?:but|however)\b",label,flags=re.I):
        text = normalizer(clause)
        for claim,pattern in _SUGAR_CLAIMS:
            def consume(m):
                before,after = m.string[:m.start()],m.string[m.end():]
                ingredient = (re.search(r'\b(?:with|including|includes|contains|containing|using)\s+(?:(?:a|an|the|only|our|some)\s+)?$',before)
                              and re.match(r'\s+(?!(?:and|or|but|labels?|labelling|labeling|claims?|certification)\b)\w+',after))
                if not ingredient:
                    if re.search(r'\b(?:not|never|isn t|isnt|nije|nisu)\b(?:\s+(?:a|an|the|made|labeled|labelled|considered|necessarily|completely|entirely|actually|product|be)){0,4}\s*$',before):
                        denied.add(claim)
                    elif not re.search(r'\b(?:may|might|could|can)\s+be\s*$',before):
                        yes.add(claim)
                return ' '
            text=pattern.sub(consume,text)
    return yes-denied

def _sugar_claims(text):
    claims=set()
    for claim, pattern in _SUGAR_CLAIMS:
        text, count = pattern.subn(' ', text)
        if count:
            claims.add(claim)
    return claims,text


# Whole, named culinary oils are distinct foods from olives, spreads, sauces
# and fish preserved in oil. Use the same food-label identity on both sources;
# publisher keywords, manufacturer names and the nutrient values are not proof.
_OIL_SEEDS = frozenset("olive canola sunflower peanut walnut sesame rapeseed coconut soy soybean safflower grapeseed corn almond linseed flaxseed avocado palm poppyseed cottonseed wheatgerm hazelnut pistachio macadamia pumpkin".split())
_OIL_GRADES = frozenset("extra virgin refined unrefined organic pure toasted roasted cold pressed".split())
_OIL_NAMES = _OIL_GRADES | {"oil", "cooking", "frying", "edible", "vegetable", "natural", "original", "premium", "pct100z", "expeller", "light"}

def whole_oil_intent(words):
    words=set(words)
    seeds=words & _OIL_SEEDS
    if "oil" in words and len(seeds)==1 and words <= seeds | _OIL_GRADES | {"oil"}:
        return next(iter(seeds)), words & _OIL_GRADES
    return None

def whole_oil_label(name, intent, brand_fields=()):
    if not intent:return True
    seed,grades=intent
    # Strip actual leading manufacturer fields, never an arbitrary phrase.
    parts=[normalize(p) for p in name.split(",") if normalize(p)]
    marks={normalize(v) for v in brand_fields if v}
    while len(parts)>1 and parts[0] in marks and "oil" not in parts[0].split():parts.pop(0)
    if not parts:return False
    label=set(" ".join(parts).split())
    if not grades <= label or label & {"blend","blended","mixture","spray","spread"}:return False
    if parts[0]=="oil":
        # Public generic labels are "Oil, olive, extra virgin" etc.; exclude
        # multi-oil mixtures even when their first constituent is requested.
        return seed in label and not (label & (_OIL_SEEDS - {seed}))
    # For brand listings, prove the named oil is the main food. A flavour
    # repeated after a comma must not turn a tuna tin or crisp into pure oil.
    head=set(parts[0].split())
    return {seed,"oil"} <= head and head <= _OIL_NAMES | {seed} and grades<=head


def search(term):
    sugar_claims, remaining = _sugar_claims(normalize(term))
    words=query_words(remaining) if sugar_claims else query_words(term)
    if not words and not sugar_claims:return []
    _,_,index=catalogue()
    ranked=[]
    key=' '.join(sorted(words))
    preferred=PREFERRED.get(key,())
    requested=set(words)
    oil=whole_oil_intent(words)
    neg_query=_negative_name_words(' '.join(words))
    # Croatian whole-word aliases must not match unrelated English compound names.
    exact_words={'honey','egg','grapes','salt'}
    produce = produce_intent(words) if not sugar_claims else None
    lookup = [_PRODUCE_FORMS.get(w, w) for w in words]
    for id_,name,terms,neg_name,row in index:
        if oil and not whole_oil_label(row["foodName"],oil):continue
        if sugar_claims and not sugar_claims.issubset(publisher_sugar_claims(row['foodName'])):
            continue
        if neg_query-neg_name or (requested-neg_query) & neg_name:
            continue
        # A word such as 'pre-boiled' in a product name does not override its
        # explicit final state ('uncooked'). Never return its dry-weight values as cooked.
        if (requested - neg_query) & {'cooked','boiled','simmered'} and 'uncooked' in name.split():
            continue
        if id_ in preferred:
            score=100-preferred.index(id_)
        elif all(word in terms or (len(word)>=3 and (word not in exact_words or word+'s' in terms) and any(token.startswith(word) for token in terms)) or
                 (word=='cooked' and any(x in terms for x in ('boiled','simmered'))) for word in lookup):
            name_words=set(name.split())
            score=12*(name==key)+6*(name.startswith(key+' '))+sum(2*(word in name_words)+(word in terms) for word in words)
            if set(name_words).intersection({'industrial','sauce','burger','salad','dish','powder'}):score-=2
        else:continue
        # Fresh whole food ahead of juice, snack or dried variant; frozen, canned
        # and product-specific requests retain the publisher's ordinary ranking.
        priority = produce_rank(row["foodName"], produce)
        ranked.append((-int(id_ in preferred), -priority, -score, len(name), name, id_, row))
    return [{'provider':PROVIDER,'release':RELEASE,'sourceId':id_,'name':r['foodName']} for _,_,_,_,_,id_,r in sorted(ranked)[:15]]


def _quantity(row):
    x=row.get('quantity')
    if x is None or type(x) not in (int,Decimal) or not Decimal(x).is_finite() or x<0:
        return None
    return Decimal(x)


def _mapped_unit(unit):
    return {'\u00b5g':'ug','\u03bcg':'ug'}.get(unit,unit)


def search_energy_per_100g(food_ids):
    """Batch projection from the same public immutable catalogue as the detail."""
    by_id,_,_=catalogue()
    result={}
    for food_id in food_ids:
        row=by_id.get(food_id) or {}
        calories=row.get('calories') or {}
        amount=_quantity(calories)
        result[food_id]=str(amount) if amount is not None and calories.get('unit')=='kcal' else None
    return result


def draft(food_id):
    if not FOOD_ID.fullmatch(food_id):
        raise DomainError('Neispravan identifikator namirnice.',422)
    by_id,definitions,_=catalogue()
    row=by_id.get(food_id)
    if row is None:raise DomainError('Zapis namirnice nije pronađen.',404)
    name=row['foodName']
    url=row['uri']
    uri=urlsplit(url)
    if uri.scheme!='https' or uri.netloc!='www.matvaretabellen.no' or not uri.path.startswith('/en/'):
        raise DomainError('Neispravan izvor zapisa.',502)
    observations=[]
    macros={}
    micros={}
    calories=row.get('calories') or {}
    amount=_quantity(calories)
    if amount is not None and calories.get('unit')=='kcal':
        observations.append(m.NutrientObservation(nutrientId='NO:ENERC_KCAL',value=amount,unit='kcal',name='Energy'))
        macros['kcal']=amount
    seen={}
    for entry in row['constituents']:
        nutrient=entry['nutrientId']
        definition=definitions.get(nutrient) or {}
        v=_quantity(entry)
        unit=entry.get('unit') or definition.get('unit') or ''
        observations.append(m.NutrientObservation(nutrientId='NO:'+nutrient,value=v,unit=unit,name=definition.get('name',nutrient)))
        if v is not None:
            seen.setdefault(nutrient,set()).add((v,unit))
    for nutrient,values in seen.items():
        if len(values)!=1:continue
        v,unit=next(iter(values))
        # Never turn an unrepresentably small reading into an apparent measured zero.
        if v!=round(v,3):continue
        if nutrient in MACROS and unit=='g':macros[MACROS[nutrient]]=v
        if nutrient in MICROS:
            label,expected=MICROS[nutrient]
            if _mapped_unit(unit)==expected:micros[label]=m.Micronutrient(value=v,unit=expected)
    return m.Food(name=name[:150],source=SOURCE,sourceId=food_id,unit='g',state='label',
        nutrients=macros,micronutrients=micros,nutritionData=m.NutritionData(
            matvaretabellen=m.MatvaretabellenSource(description=name,foodId=food_id,release=RELEASE,url=url,nutrients=macros),
            basis='100g',carbDefinition='eu_available' if 'carbs' in macros else 'unknown',
            energyMethod='declared' if 'kcal' in macros else 'unknown',originalValues=observations))
