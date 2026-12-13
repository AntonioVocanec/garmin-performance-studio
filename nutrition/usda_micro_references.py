"""USDA FoodData Central, checked 2026-12-13. Generic gaps are estimated separately from original declarations.

Audited sources map to SR Legacy estimates for gaps only. Store only missing nutrients,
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
    # Sugars, granulated
    "746784": ('Foundation', 'Sugars, granulated', 169655, {
        'fluorid:mg': '0', 'folat (dfe):ug': '0', 'folat (ukupno):ug': '0', 'folna kiselina:ug': '0',
        'selen:ug': '0.6', 'vitamin a (iu):IU': '0', 'vitamin a (rae):ug': '0', 'vitamin b1 (tiamin):mg': '0',
        'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.019', 'vitamin b3 (niacin):mg': '0',
        'vitamin b5 (pantotenska kiselina):mg': '0', 'vitamin b6:mg': '0', 'vitamin c:mg': '0',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0', 'vitamin k1 (filokinon):ug': '0',
    }),
    # Egg, white, raw, fresh
    "747997": ('Foundation', 'Eggs, Grade A, Large, egg white', 172183, {
        'bakar:mg': '0.023', 'cink:mg': '0.03', 'folat (dfe):ug': '4', 'folat (ukupno):ug': '4',
        'folna kiselina:ug': '0', 'fosfor:mg': '15', 'kalcij:mg': '7', 'kalij:mg': '163', 'magnezij:mg': '11',
        'mangan:mg': '0.011', 'natrij:mg': '166', 'vitamin a (iu):IU': '0', 'vitamin a (rae):ug': '0',
        'vitamin b1 (tiamin):mg': '0.004', 'vitamin b12:ug': '0.09', 'vitamin b3 (niacin):mg': '0.105',
        'vitamin b5 (pantotenska kiselina):mg': '0.19', 'vitamin b6:mg': '0.005', 'vitamin c:mg': '0',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0', 'vitamin k1 (filokinon):ug': '0',
        'željezo:mg': '0.08',
    }),
    # Oil, canola
    "748278": ('Foundation', 'Oil, canola', 172336, {
        'bakar:mg': '0', 'cink:mg': '0', 'folat (dfe):ug': '0', 'folat (ukupno):ug': '0',
        'folna kiselina:ug': '0', 'fosfor:mg': '0', 'kalcij:mg': '0', 'kalij:mg': '0', 'magnezij:mg': '0',
        'mangan:mg': '0', 'natrij:mg': '0', 'selen:ug': '0', 'vitamin a (iu):IU': '0', 'vitamin a (rae):ug': '0',
        'vitamin b1 (tiamin):mg': '0', 'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0',
        'vitamin b3 (niacin):mg': '0', 'vitamin b5 (pantotenska kiselina):mg': '0', 'vitamin b6:mg': '0',
        'vitamin c:mg': '0', 'vitamin d (d2 + d3):ug': '0', 'vitamin k1 (filokinon):ug': '71.3',
        'željezo:mg': '0',
    }),
    # Wheat flour, white, all-purpose, enriched, bleached
    "789890": ('Foundation', 'Flour, wheat, all-purpose, enriched, bleached', 168894, {
        'folat (dfe):ug': '291', 'folna kiselina:ug': '154', 'vitamin a (iu):IU': '0', 'vitamin a (rae):ug': '0',
        'vitamin b12:ug': '0', 'vitamin b5 (pantotenska kiselina):mg': '0.438', 'vitamin c:mg': '0',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.06',
        'vitamin k1 (filokinon):ug': '0.3',
    }),
    # Rice, brown, long-grain, raw (Includes foods for USDA's Food Distribution Program)
    "2512380": ('Foundation', 'Rice, brown, long grain, unenriched, raw', 169703, {
        'folat (dfe):ug': '23', 'folat (ukupno):ug': '23', 'folna kiselina:ug': '0', 'vitamin a (iu):IU': '0',
        'vitamin a (rae):ug': '0', 'vitamin b12:ug': '0', 'vitamin b5 (pantotenska kiselina):mg': '1.065',
        'vitamin c:mg': '0', 'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.6',
        'vitamin k1 (filokinon):ug': '0.6',
    }),
    # Squash, summer, zucchini, includes skin, raw
    "2685568": ('Foundation', 'Squash, summer, green, zucchini, includes skin, raw', 169291, {
        'folat (dfe):ug': '24', 'folna kiselina:ug': '0', 'selen:ug': '0.2', 'vitamin a (iu):IU': '200',
        'vitamin a (rae):ug': '10', 'vitamin b1 (tiamin):mg': '0.045', 'vitamin b12:ug': '0',
        'vitamin b2 (riboflavin):mg': '0.094', 'vitamin b3 (niacin):mg': '0.451',
        'vitamin b5 (pantotenska kiselina):mg': '0.204', 'vitamin b6:mg': '0.163', 'vitamin d (d2 + d3):ug': '0',
        'vitamin e (alfa-tokoferol):mg': '0.12', 'vitamin k1 (filokinon):ug': '4.3',
    }),
    # Tomato products, canned, paste, without salt added (Includes foods for USDA's Food Distribution Program)
    "2685580": ('Foundation', 'Tomato, paste, canned, without salt added', 170459, {
        'folat (dfe):ug': '12', 'folat (ukupno):ug': '12', 'folna kiselina:ug': '0', 'selen:ug': '5.3',
        'vitamin a (iu):IU': '1525', 'vitamin a (rae):ug': '76', 'vitamin b1 (tiamin):mg': '0.06',
        'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.153', 'vitamin b3 (niacin):mg': '3.076',
        'vitamin b5 (pantotenska kiselina):mg': '0.142', 'vitamin b6:mg': '0.216', 'vitamin d (d2 + d3):ug': '0',
        'vitamin e (alfa-tokoferol):mg': '4.3', 'vitamin k1 (filokinon):ug': '11.4',
    }),
    # Yogurt, Greek, plain, lowfat
    "2705423": ('Survey (FNDDS)', 'Yogurt, Greek, low fat milk, plain', 170903, {
        'mangan:mg': '0.007', 'vitamin a (iu):IU': '309', 'vitamin b5 (pantotenska kiselina):mg': '0.47',
    }),
    # Egg, yolk, raw, fresh
    "2707172": ('Survey (FNDDS)', 'Egg, yolk only, raw', 172184, {
        'mangan:mg': '0.055', 'vitamin a (iu):IU': '1442', 'vitamin b5 (pantotenska kiselina):mg': '2.99',
    }),
    # Bananas, raw
    "2709224": ('Survey (FNDDS)', 'Banana, raw', 173944, {
        'fluorid:mg': '0.0022', 'mangan:mg': '0.27', 'vitamin a (iu):IU': '64',
        'vitamin b5 (pantotenska kiselina):mg': '0.334',
    }),
    # Spinach, raw
    "2709614": ('Survey (FNDDS)', 'Spinach, raw', 168462, {
        'mangan:mg': '0.897', 'vitamin a (iu):IU': '9377', 'vitamin b5 (pantotenska kiselina):mg': '0.065',
    }),
    # Broccoli, raw
    "2709643": ('Survey (FNDDS)', 'Broccoli, raw', 170379, {
        'mangan:mg': '0.21', 'vitamin a (iu):IU': '623', 'vitamin b5 (pantotenska kiselina):mg': '0.573',
    }),
    # Coriander (cilantro) leaves, raw
    "2709782": ('Survey (FNDDS)', 'Cilantro, raw', 169997, {
        'mangan:mg': '0.426', 'vitamin a (iu):IU': '6748', 'vitamin b5 (pantotenska kiselina):mg': '0.57',
    }),
    # Garlic, raw
    "2709786": ('Survey (FNDDS)', 'Garlic, raw', 169230, {
        'mangan:mg': '1.672', 'vitamin a (iu):IU': '9', 'vitamin b5 (pantotenska kiselina):mg': '0.596',
    }),
    # Onions, raw
    "2709795": ('Survey (FNDDS)', 'Onions, raw', 170000, {
        'fluorid:mg': '0.0011', 'mangan:mg': '0.129', 'vitamin a (iu):IU': '2',
        'vitamin b5 (pantotenska kiselina):mg': '0.123',
    }),
    # Peas, green, raw
    "2709797": ('Survey (FNDDS)', 'Green peas, raw', 170419, {
        'mangan:mg': '0.41', 'vitamin a (iu):IU': '765', 'vitamin b5 (pantotenska kiselina):mg': '0.104',
    }),
    # Peppers, sweet, green, raw
    "2709800": ('Survey (FNDDS)', 'Peppers, sweet, green, raw', 170427, {
        'fluorid:mg': '0.002', 'mangan:mg': '0.122', 'vitamin a (iu):IU': '370',
        'vitamin b5 (pantotenska kiselina):mg': '0.099',
    }),
    # Oil, olive, salad or cooking
    "2710186": ('Survey (FNDDS)', 'Olive oil', 171413, {
        'mangan:mg': '0', 'vitamin a (iu):IU': '0', 'vitamin b5 (pantotenska kiselina):mg': '0',
    }),
    # Sugars, brown
    "2710260": ('Survey (FNDDS)', 'Sugar, brown', 168833, {
        'mangan:mg': '0.064', 'vitamin a (iu):IU': '0', 'vitamin b5 (pantotenska kiselina):mg': '0.132',
    }),
    # Tomatoes, red, ripe, canned, packed in tomato juice
    "333281": ('Foundation', 'Tomatoes, canned, red, ripe, diced', 170051, {
        'fluorid:mg': '0.0051', 'folat (dfe):ug': '8', 'folat (ukupno):ug': '8', 'folna kiselina:ug': '0',
        'selen:ug': '0.7', 'vitamin a (iu):IU': '408', 'vitamin a (rae):ug': '20',
        'vitamin b1 (tiamin):mg': '0.575', 'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.055',
        'vitamin b3 (niacin):mg': '0.712', 'vitamin b5 (pantotenska kiselina):mg': '0.117',
        'vitamin b6:mg': '0.111', 'vitamin c:mg': '12.6', 'vitamin d (d2 + d3):ug': '0',
        'vitamin e (alfa-tokoferol):mg': '0.59', 'vitamin k1 (filokinon):ug': '2.6',
    }),
    # Spices, garlic powder
    "2493482": ('Branded', 'GARLIC POWDER', 171325, {
        'bakar:mg': '0.533', 'cink:mg': '2.99', 'folat (dfe):ug': '47', 'folat (ukupno):ug': '47',
        'folna kiselina:ug': '0', 'fosfor:mg': '414', 'kalcij:mg': '79', 'kalij:mg': '1193',
        'magnezij:mg': '77', 'mangan:mg': '0.979', 'selen:ug': '23.9', 'vitamin a (iu):IU': '0',
        'vitamin a (rae):ug': '0', 'vitamin b1 (tiamin):mg': '0.435', 'vitamin b12:ug': '0',
        'vitamin b2 (riboflavin):mg': '0.141', 'vitamin b3 (niacin):mg': '0.796',
        'vitamin b5 (pantotenska kiselina):mg': '0.743', 'vitamin b6:mg': '1.654', 'vitamin c:mg': '1.2',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '0.67',
        'vitamin k1 (filokinon):ug': '0.4', 'željezo:mg': '5.65',
    }),
    # Tomato products, canned, puree, without salt added
    "2685582": ('Foundation', 'Tomato, puree, canned', 170460, {
        'folat (dfe):ug': '11', 'folat (ukupno):ug': '11', 'folna kiselina:ug': '0', 'selen:ug': '0.7',
        'vitamin a (iu):IU': '510', 'vitamin a (rae):ug': '26', 'vitamin b1 (tiamin):mg': '0.025',
        'vitamin b12:ug': '0', 'vitamin b2 (riboflavin):mg': '0.08', 'vitamin b3 (niacin):mg': '1.466',
        'vitamin b5 (pantotenska kiselina):mg': '0.44', 'vitamin b6:mg': '0.126',
        'vitamin d (d2 + d3):ug': '0', 'vitamin e (alfa-tokoferol):mg': '1.97',
        'vitamin k1 (filokinon):ug': '3.4',
    }),
    # Leavening agents, yeast, baker's, active dry · NDB 18375
    "2710005": ('Survey (FNDDS)', 'Yeast', 175043, {
        'mangan:mg': '0.312', 'vitamin a (iu):IU': '0', 'vitamin b5 (pantotenska kiselina):mg': '13.5',
    }),
    # Chocolate-flavored hazelnut spread · NDB 19125
    "2710289": ('Survey (FNDDS)', 'Chocolate hazelnut spread', 168000, {
        'mangan:mg': '0.868', 'vitamin a (iu):IU': '3', 'vitamin b5 (pantotenska kiselina):mg': '0.357',
    }),
    # Candies, semisweet chocolate · NDB 19080
    "2710333": ('Survey (FNDDS)', 'Chocolate chips', 167976, {
        'mangan:mg': '0.8', 'vitamin a (iu):IU': '0', 'vitamin b5 (pantotenska kiselina):mg': '0.105',
    }),
    # Alcoholic beverage, wine, table, white · NDB 14106
    "2710689": ('Survey (FNDDS)', 'Wine, white', 174837, {
        'fluorid:mg': '0.202', 'mangan:mg': '0.117', 'vitamin a (iu):IU': '0',
        'vitamin b5 (pantotenska kiselina):mg': '0.045',
    }),
    # Alcoholic beverage, rice (sake) · NDB 43479
    "2710691": ('Survey (FNDDS)', 'Wine, rice', 167723, {
        'vitamin a (iu):IU': '0',
    }),
    # Beverages, water, tap, drinking · NDB 14411
    "2710707": ('Survey (FNDDS)', 'Water, tap', 173647, {
        'fluorid:mg': '0.0712', 'mangan:mg': '0', 'vitamin a (iu):IU': '0',
        'vitamin b5 (pantotenska kiselina):mg': '0',
    }),
    # Beverages, ABBOTT, EAS whey protein powder · NDB 14033
    "2710731": ('Survey (FNDDS)', 'Nutritional powder mix (EAS Whey Protein Powder)', 173167, {
        'vitamin a (iu):IU': '54',
    }),
    # Beverages, Energy Drink, Monster, fortified with vitamins C, B2, B3, B6, B12 · NDB 14627
    "2710747": ('Survey (FNDDS)', 'Energy drink (Monster)', 171935, {
        'mangan:mg': '0.005', 'vitamin a (iu):IU': '0', 'vitamin b5 (pantotenska kiselina):mg': '0',
    }),
}

# Verified catalogue links only. Other profiles are display-only comparisons.
CATALOG_SOURCES = frozenset({
    '746784', '747997', '748278', '748967', '789890', '2346388',
    '2346394', '2512380', '2644283', '2646170', '2685568', '2685580',
    '2705423', '2707172', '2709224', '2709614', '2709643', '2709782',
    '2709786', '2709795', '2709797', '2709800', '2710186', '2710260',
    # Single-ingredient FNDDS recipes verified against their 100 g NDB component.
    '2710333', '2710289', '2710747', '2710731', '2710707', '2710691', '2710689', '2710005',
    # Canned tomatoes. Puree uses only fields shared by both salt variants.
    '2685582', '333281',
})

# Audited label per 100 g. Only missing micros qualify, never replace declared macros.
# Compare the original USDA observations as well as the product ID and description.
BRANDED_SIGNATURES = {
    '2020713': {'1004': '6.25', '1093': '0.0', '1005': '67.5', '1003': '12.5', '1008': '375.0'},
    '2021609': {'1093': '0.0', '1004': '0.0', '1005': '100.0', '1003': '0.0', '1008': '375.0'},
    '2120877': {'1003': '0.0', '1008': '0.0', '1005': '0.0', '1004': '0.0', '1093': '39333.0'},
    '2157235': {'1005': '166.67', '1003': '0.0', '1093': '0.0', '1008': '0.0', '1004': '0.0'},
    '2493482': {'1093': '0.0', '1003': '0.0', '1004': '0.0', '1008': '0.0', '1005': '125.0'},
    '2542726': {'1008': '714.0', '1003': '0.0', '1093': '0.0', '1005': '0.0', '1004': '78.57'},
}
