"""Independent pairs of equal-length diary windows, ordered by count then distance."""
from collections import defaultdict


def choose_pairs(candidates, *, budget=300_000):
    """Select (cost, left_dates, right_dates, payload) without data reuse.

    Only dates and matching distance participate in selection, never the outcome.
    A run uses one day, or a contiguous window of two/three days. Split separate
    components, then branch on the fewest options. Cap work (not elapsed time)
    for adversarial set packing problems. Never publish an uncertified result.
    """
    if not candidates:
        return [], True
    pairs, windows = {}, set()
    for cost, left, right, value in candidates:
        a, b = sorted((tuple(sorted(left)), tuple(sorted(right))))
        if not a or not b or set(a).intersection(b):
            continue
        if (a,b) not in pairs or cost < pairs[a,b][0]:
            pairs[a,b] = cost, value
            windows.update((a,b))
    # Equal-sized intervals in earliest-finish order. The order also breaks ties.
    indices = {w:i for i,w in enumerate(sorted(windows))}
    edges = [0]*len(indices)
    price, payload = {}, {}
    for (a,b),(cost,value) in pairs.items():
        i,j = indices[a],indices[b]
        edges[i] |= 1<<j
        edges[j] |= 1<<i
        # Exact binary rational costs avoid tolerance-dependent tie breaking.
        price[i,j] = price[j,i] = float(cost).as_integer_ratio()
        payload[i,j] = value
    scale = max((d for _,d in price.values()), default=1)
    price = {ij:v*(scale//d) for ij,(v,d) in price.items()}
    by_day = defaultdict(int)
    for window, i in indices.items():
        for day in window:
            by_day[day] |= 1<<i
    conflicts = [0]*len(indices)
    for w,i in indices.items():
        for day in w:
            conflicts[i] |= by_day[day]
    neighbors = [tuple(sorted(bits(row), key=lambda j:price[i,j])) for i,row in enumerate(edges)]

    pending = (1<<len(edges))-1
    chosen = []
    while pending:
        frontier = pending & -pending
        component = 0
        while frontier:
            i = frontier.bit_length()-1
            component |= 1<<i
            frontier = (frontier | edges[i] | conflicts[i]) & ~component
        pending ^= component
        solution, spent = _component(component, edges, conflicts, price, neighbors, budget)
        budget -= spent
        if budget < 0:
            return [], False
        chosen.extend(solution)
    ordered = sorted(chosen, key=lambda ij:(price[ij], ij))
    return [payload[ij] for ij in ordered], True


def bits(mask):
    while mask:
        bit = mask & -mask
        yield bit.bit_length()-1
        mask ^= bit


def _bipartition(component, edges):
    left, right, frontier = component & -component, 0, component & -component
    while frontier:
        bit = frontier & -frontier
        fringe = edges[bit.bit_length()-1]
        if bit & left:
            if fringe & left:
                return None
            frontier |= fringe & ~right
            right |= fringe
        else:
            if fringe & right:
                return None
            frontier |= fringe & ~left
            left |= fringe
        frontier ^= bit
    return list(bits(left)), list(bits(right))


def _assignment(a,b,price):
    """Minimum-cost rectangular assignment by shortest augmenting paths.

    Missing edges cost more than every real edge in a matching combined.
    Padding with those edges gives cardinality priority over total cost.
    """
    if len(a)>len(b):
        a,b = b,a
    n,m = len(a),len(b)
    missing = n * max(price.values()) + 1
    matrix = [[0]+[price.get((i,j),missing) for j in b] for i in a]
    left = [0]*(n+1)
    right = [0]*(m+1)
    # Index zero is a dummy column containing the new unmatched row.
    match = [0]*(m+1)
    for row in range(1,n+1):
        parent = [0]*(m+1)
        used = [False]*(m+1)
        slack = [None]*(m+1)
        match[0] = row
        current = 0
        while match[current]:
            used[current] = True
            i = match[current]
            next_col = None
            for j in range(1,m+1):
                if used[j]:
                    continue
                reduced = matrix[i-1][j]-left[i]-right[j]
                if slack[j] is None or reduced<slack[j]:
                    slack[j], parent[j] = reduced,current
                if next_col is None or slack[j]<slack[next_col]:
                    next_col = j
            step = slack[next_col]
            for j in range(m+1):
                if used[j]:
                    left[match[j]] += step
                    right[j] -= step
                else:
                    slack[j] -= step
            current = next_col
        while current:
            match[current] = match[parent[current]]
            current = parent[current]
    return [tuple(sorted((a[i-1],b[j-1]))) for j,i in enumerate(match)
            if j and i and matrix[i-1][j]!=missing]


def _component(component, edges, conflicts, price, neighbors, budget):
    # A common case is two clearly separated bands of intake or weather.
    # With no sharing of diary windows this is ordinary bipartite assignment.
    if all(conflicts[i]==1<<i for i in bits(component)):
        sides = _bipartition(component,edges)
        if sides:
            return _assignment(*sides,price), 0
    # Seed with schedules starting from the edges of the calendar. Pairing
    # opposite ends can preserve both parities in overlapping two-day windows.
    def seed(last):
        result = []
        available = component
        while available:
            i = (available & -available).bit_length()-1
            possible = edges[i] & available
            available ^= 1<<i
            if possible:
                j = (possible if last else possible & -possible).bit_length()-1
                result.append((i,j))
                available &= ~(conflicts[i] | conflicts[j])
        return result

    best = min((seed(False),seed(True)), key=lambda rows:(-len(rows),sum(price[p] for p in rows)))
    best_cost = sum(price[p] for p in best)
    chosen, seen = [], {}
    spent = 0

    def visit(available, cost):
        nonlocal best, best_cost, spent
        spent += available.bit_count()+1
        if spent>budget:
            return
        if len(chosen)>len(best) or (len(chosen)==len(best) and cost<best_cost):
            best, best_cost = chosen.copy(), cost
        goal = len(best)-len(chosen)
        if available.bit_count() < 2*goal or not available:
            return
        rank = (-len(chosen), cost)
        if available in seen and seen[available]<=rank:
            return
        seen[available] = rank

        # Greedily selecting earliest-finishing windows gives the greatest
        # possible number of independent endpoints, ignoring pair feasibility.
        occupied = bound = active = 0
        pivot, fewest = None, len(edges)+1
        minima = []
        for i in bits(available):
            possible = edges[i] & available
            if not possible:
                continue
            active |= 1<<i
            if not occupied & (1<<i):
                occupied |= conflicts[i]
                bound += 1
            count = possible.bit_count()
            if count < fewest:
                pivot, fewest = i, count
            if not (edges[i] & ~available):
                minima.append(price[i,neighbors[i][0]])
                continue
            for j in neighbors[i]:
                spent += 1
                if possible & (1<<j):
                    minima.append(price[i,j])
                    break
        bound //= 2
        if spent>budget:
            return
        if bound < goal or not bound:
            return
        # Each chosen pair pays at least the minimum incident cost of each
        # endpoint. The cheapest 2*bound minima yield a safe lower bound.
        lower = cost*2 + sum(sorted(minima)[:2*bound])
        def optimal():
            return len(best)==len(chosen)+bound and lower>=2*best_cost

        if optimal():
            return
        if conflicts[pivot] != 1<<pivot:
            pivot = (active & -active).bit_length()-1
        for j in neighbors[pivot]:
            if active & (1<<j):
                chosen.append((min(pivot,j),max(pivot,j)))
                visit(active & ~(conflicts[pivot] | conflicts[j]), cost+price[pivot,j])
                chosen.pop()
                if spent>budget or optimal():
                    return
        # All pairings that leave this endpoint unused.
        visit(active ^ (1<<pivot), cost)

    visit(component,0)
    return best, spent
