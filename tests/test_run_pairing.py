from datetime import date,timedelta
from itertools import combinations
from random import Random
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_comparison import earlier_intake, conditions
from studio_analytics.run_diagnostics import contrasts, diary_issue
from studio_analytics.run_pairing import choose_pairs

END = date(2026, 1, 1)


def day(i):
    return str(END - timedelta(days=i))


def sample(i, pace, level):
    return dict(day=day(i), diary=day(i+1), pace=pace, pulse=130+level,
                measured=5, expected=5, load=60, carbs=100+100*level,
                during=15+20*level, two=200+200*level, finish=None,
                onset=None, temp=4*level, humidity=10*level, head=3*level)


def brute(edges):
    def score(i,used):
        if i==len(edges):
            return 0,0
        best=score(i+1,used)
        cost,a,b,_=edges[i]
        if not (a|b)&used:
            n,total=score(i+1,used|a|b)
            best=min(best,(n-1,total+cost))
        return best
    return score(0,set())


class Pairing(TestCase):
    def test_exact_against_exhaustive_day_packing(self):
        random = Random(21)
        for width in [1,2,3]:
            for _ in range(100):
                edges = []
                for i,j in combinations(range(9),2):
                    if j-i>=width and random.random()<.35:
                        edges.append((random.randrange(10),set(range(i,i+width)),
                                      set(range(j,j+width)),len(edges)))
                ids,exact = choose_pairs(edges)
                self.assertTrue(exact)
                self.assertEqual((-len(ids),sum(edges[i][0] for i in ids)),brute(edges))
                self.assertEqual(choose_pairs(reversed(edges)),(ids,True))

    def test_minimum_total_distance_after_cardinality(self):
        edges = [(v,{a},{b},k) for k,(a,b,v) in enumerate([
            (1,2,0), (3,4,9), (1,3,2), (2,4,3), (2,3,1)])]
        self.assertEqual(choose_pairs(edges),([2,3],True))

    def test_independent_weather_and_food_pairs_avoid_greedy_trap(self):
        # The zero-cost pair 0–1 leaves two incompatible remaining runs.
        rows = [sample(4+i*4,pace,level) for i,(pace,level) in enumerate(
            [(300,0),(300,1),(294,1),(306,0),(330,0),(330,1)])]
        for x in conditions(rows):
            self.assertEqual((x['n'],x['delta']),(3,1))
        for item in contrasts(rows, end=END)[::3]:
            self.assertEqual(len(item['pairs']),3)
            self.assertEqual(item['delta'],-1)
            self.assertEqual(item['omitted'],{})
        food = {}
        for i,row in enumerate(rows):
            level = int(row['temp']/4)
            row['carbs']=100
            for j in [1,2,3]:
                food[day(4+i*4+j)]=dict(complete=True,entries=1,carbs=100 if j==1 else 100+100*level)
        lag = earlier_intake(rows, END, food, diary_issue)
        self.assertEqual((lag['n'], lag['delta']),(3,1))

    def test_dense_history(self):
        for width in (1,2,3):
            edges = [(0,range(i,i+width),range(j,j+width),(i,j))
                     for i,j in combinations(range(180),2) if j-i>=width]
            selected, exact = choose_pairs(edges)
            self.assertTrue(exact)
            self.assertEqual(len(selected),90//width)

    def test_limited_solver_never_publishes_an_uncertified_direction(self):
        self.assertEqual(choose_pairs([(1,{1},{2},1),(1,{1},{3},2),(1,{2},{3},3)],budget=0),
                         ([],False))
        rows = [sample(4+i*4,310,i%2) for i in range(8)]
        with patch('studio_analytics.run_diagnostics.choose_pairs',return_value=([],False)):
            item=contrasts(rows,end=END)[0]
            self.assertTrue(item['limited'])
            self.assertIsNone(item['delta'])
            self.assertNotIn('pattern',item)
        with patch('studio_analytics.run_comparison.choose_pairs',return_value=([],False)):
            for item in [*conditions(rows),earlier_intake(rows,END,{},diary_issue)]:
                self.assertTrue(item['limited'])
                self.assertIsNone(item['delta'])
