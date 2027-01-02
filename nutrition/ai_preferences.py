import json
from pathlib import Path

CATALOG = json.loads(Path(__file__).with_name('ai-recipe-preferences.json').read_text(encoding='utf-8'))
BASE_LABELS = {item['id']: item['label'] for item in CATALOG['bases']}
PREFERENCES = {item['id']:item for group in CATALOG['groups'] for item in group['items']}


def validate_preferences(values):
    selected = set(values)
    if len(selected) != len(values) or not selected <= PREFERENCES.keys():
        raise ValueError('Odaberi valjane brze naputke.')
    if len(selected.intersection(CATALOG['cuisines'])) > 1:
        raise ValueError('Odaberi jednu kuhinju.')
    for left, right in CATALOG['conflicts']:
        if left in selected and right in selected:
            raise ValueError(f"Sukob naputaka: {PREFERENCES[left]['label']} i {PREFERENCES[right]['label']}.")
    return values


def preference_instructions(values):
    return [PREFERENCES[value]['instruction'] for value in values]
