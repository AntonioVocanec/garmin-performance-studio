"""USDA FoodData Central, checked 2026-12-13. Estimates only, never diary observations.

Each public source maps to an SR Legacy comparison. Store only missing nutrients,
in the diary units shown in each key, per 100 g. Omit added vitamin D for milk.
"""

PROFILES = {
    # Egg, whole, raw, fresh
    "748967": ('Foundation', 'Eggs, Grade A, Large, egg whole', 171287, {
        'fluorid:mg': '0.0011', 'folat (dfe):ug': '47', 'folna kiselina:ug': '0', 'vitamin a (iu):IU': '540',
        'vitamin b5 (pantotenska kiselina):mg': '1.533', 'vitamin c:mg': '0',
        'vitamin e (alfa-tokoferol):mg': '1.05', 'vitamin k1 (filokinon):ug': '0.3',
    }),
    # Cereals, oats, regular and quick, not fortified, dry
    "2020713": ('Branded', 'OATS', 173904, {
        'bakar:mg': '0.391', 'cink:mg': '3.64', 'folat (dfe):ug': '32', 'folat (ukupno):ug': '32',
        'folna kiselina:ug': '0', 'fosfor:mg': '410', 'kalij:mg': '362', 'magnezij:mg': '138',
        'mangan:mg': '3.63', 'selen:ug': '28.9', 'vitamin a (rae):ug': '0', 'vitamin b1 (tiamin):mg': '0.46',
        'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.155', 'vitamin b3 (niacin):mg': '1.125',
        'vitamin b5 (pantotenska kiselina):mg': '1.12', 'vitamin b6:mg': '0.1', 'vitamin d (d2 + d3):ug': '0',
        'vitamin e (alfa-tokoferol):mg': '0.42', 'vitamin k1 (filokinon):ug': '2',
    }),
    # Sugars, granulated
    "2021609": ('Branded', 'SUGAR', 169655, {
        'bakar:mg': '0.007', 'cink:mg': '0.01', 'fluorid:mg': '0', 'folat (dfe):ug': '0',
        'folat (ukupno):ug': '0', 'folna kiselina:ug': '0', 'fosfor:mg': '0', 'kalcij:mg': '1', 'kalij:mg': '2',
        'magnezij:mg': '0', 'mangan:mg': '0.004', 'selen:ug': '0.6', 'vitamin a (iu):IU': '0',
        'vitamin a (rae):ug': '0', 'vitamin b1 (tiamin):mg': '0', 'vitamin b12:ug': '0',
        'vitamin b2 (riboflavin):mg': '0.019', 'vitamin b3 (niacin):mg': '0',
        'vitamin b5 (pantotenska kiselina):mg': '0', 'vitamin b6:mg': '0', 'vitamin c:mg': '0',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0', 'vitamin k1 (filokinon):ug': '0',
        'željezo:mg': '0.05',
    }),
    # Milk, whole, 3.25% milkfat, with added vitamin D
    "2102008": ('Branded', 'WHOLE MILK', 171265, {
        'bakar:mg': '0.025', 'cink:mg': '0.37', 'folat (dfe):ug': '5', 'folat (ukupno):ug': '5',
        'folna kiselina:ug': '0', 'kalij:mg': '132', 'magnezij:mg': '10', 'mangan:mg': '0.004', 'selen:ug': '3.7',
        'vitamin a (rae):ug': '46', 'vitamin b1 (tiamin):mg': '0.046', 'vitamin b12:ug': '0.45',
        'vitamin b2 (riboflavin):mg': '0.169', 'vitamin b3 (niacin):mg': '0.089',
        'vitamin b5 (pantotenska kiselina):mg': '0.373', 'vitamin b6:mg': '0.036',
        'vitamin e (alfa-tokoferol):mg': '0.07', 'vitamin k1 (filokinon):ug': '0.3',
    }),
    # Salt, table
    "2120877": ('Branded', 'SALT', 173468, {
        'bakar:mg': '0.03', 'cink:mg': '0.1', 'fluorid:mg': '0.002', 'folat (dfe):ug': '0',
        'folat (ukupno):ug': '0', 'folna kiselina:ug': '0', 'fosfor:mg': '0', 'kalcij:mg': '24', 'kalij:mg': '8',
        'magnezij:mg': '1', 'mangan:mg': '0.1', 'selen:ug': '0.1', 'vitamin a (iu):IU': '0',
        'vitamin a (rae):ug': '0', 'vitamin b1 (tiamin):mg': '0', 'vitamin b12:ug': '0',
        'vitamin b2 (riboflavin):mg': '0', 'vitamin b3 (niacin):mg': '0',
        'vitamin b5 (pantotenska kiselina):mg': '0', 'vitamin b6:mg': '0', 'vitamin c:mg': '0',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0', 'vitamin k1 (filokinon):ug': '0',
        'željezo:mg': '0.33',
    }),
    # Spices, pepper, black
    "2157235": ('Branded', 'BLACK PEPPER', 170931, {
        'bakar:mg': '1.33', 'cink:mg': '1.19', 'fluorid:mg': '0.0342', 'folat (dfe):ug': '17',
        'folat (ukupno):ug': '17', 'folna kiselina:ug': '0', 'fosfor:mg': '158', 'kalij:mg': '1329',
        'magnezij:mg': '171', 'mangan:mg': '12.753', 'selen:ug': '4.9', 'vitamin a (rae):ug': '27',
        'vitamin b1 (tiamin):mg': '0.108', 'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.18',
        'vitamin b3 (niacin):mg': '1.143', 'vitamin b5 (pantotenska kiselina):mg': '1.399',
        'vitamin b6:mg': '0.291', 'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '1.04',
        'vitamin k1 (filokinon):ug': '163.7',
    }),
    # Carrots, baby, raw
    "2258587": ('Foundation', 'Carrots, baby, raw', 168568, {
        'folat (dfe):ug': '27', 'folna kiselina:ug': '0', 'vitamin a (iu):IU': '13790',
        'vitamin a (rae):ug': '690', 'vitamin b12:ug': '0', 'vitamin b5 (pantotenska kiselina):mg': '0.401',
        'vitamin c:mg': '2.6', 'vitamin d (d2 + d3):ug': '0', 'vitamin k1 (filokinon):ug': '9.4',
    }),
    # Lettuce, iceberg (includes crisphead types), raw
    "2346388": ('Foundation', 'Lettuce, iceberg, raw', 169248, {
        'folat (dfe):ug': '29', 'folat (ukupno):ug': '29', 'folna kiselina:ug': '0', 'selen:ug': '0.1',
        'vitamin a (iu):IU': '502', 'vitamin a (rae):ug': '25', 'vitamin b12:ug': '0',
        'vitamin b2 (riboflavin):mg': '0.025', 'vitamin b5 (pantotenska kiselina):mg': '0.091',
        'vitamin c:mg': '2.8', 'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.18',
    }),
    # Nuts, walnuts, english
    "2346394": ('Foundation', 'Nuts, walnuts, English, halves, raw', 170187, {
        'folat (dfe):ug': '98', 'folat (ukupno):ug': '98', 'folna kiselina:ug': '0', 'selen:ug': '4.9',
        'vitamin a (iu):IU': '20', 'vitamin a (rae):ug': '1', 'vitamin b12:ug': '0',
        'vitamin b2 (riboflavin):mg': '0.15', 'vitamin b5 (pantotenska kiselina):mg': '0.57',
        'vitamin c:mg': '1.3', 'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.7',
    }),
    # Butter, without salt
    "2542726": ('Branded', 'BUTTER', 173430, {
        'bakar:mg': '0.016', 'cink:mg': '0.09', 'fluorid:mg': '0.0028', 'folat (dfe):ug': '3',
        'folat (ukupno):ug': '3', 'folna kiselina:ug': '0', 'fosfor:mg': '24', 'kalcij:mg': '24',
        'kalij:mg': '24', 'magnezij:mg': '2', 'mangan:mg': '0.004', 'selen:ug': '1', 'vitamin a (rae):ug': '684',
        'vitamin b1 (tiamin):mg': '0.005', 'vitamin b12:ug': '0.17', 'vitamin b2 (riboflavin):mg': '0.034',
        'vitamin b3 (niacin):mg': '0.042', 'vitamin b5 (pantotenska kiselina):mg': '0.11',
        'vitamin b6:mg': '0.003', 'vitamin c:mg': '0', 'vitamin d (d2 + d3):ug': '0',
        'vitamin e (alfa-tokoferol):mg': '2.32', 'vitamin k1 (filokinon):ug': '7', 'željezo:mg': '0.02',
    }),
    # Lentils, raw
    "2644283": ('Foundation', 'Lentils, dry', 172420, {
        'folat (dfe):ug': '479', 'folat (ukupno):ug': '479', 'folna kiselina:ug': '0', 'selen:ug': '0.1',
        'vitamin a (iu):IU': '39', 'vitamin a (rae):ug': '2', 'vitamin b1 (tiamin):mg': '0.873',
        'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.211', 'vitamin b3 (niacin):mg': '2.605',
        'vitamin b5 (pantotenska kiselina):mg': '2.14', 'vitamin b6:mg': '0.54', 'vitamin c:mg': '4.5',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.49', 'vitamin k1 (filokinon):ug': '5',
    }),
    # Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw
    "2646170": ('Foundation', 'Chicken, breast, boneless, skinless, raw', 171077, {
        'folat (dfe):ug': '9', 'folat (ukupno):ug': '9', 'folna kiselina:ug': '0', 'selen:ug': '22.8',
        'vitamin a (iu):IU': '30', 'vitamin a (rae):ug': '9', 'vitamin b1 (tiamin):mg': '0.094',
        'vitamin b12:ug': '0.21', 'vitamin b2 (riboflavin):mg': '0.177', 'vitamin b3 (niacin):mg': '9.6',
        'vitamin b5 (pantotenska kiselina):mg': '1.495', 'vitamin b6:mg': '0.811', 'vitamin c:mg': '0',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.56', 'vitamin k1 (filokinon):ug': '0',
    }),
}
