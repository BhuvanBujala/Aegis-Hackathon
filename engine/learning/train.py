"""Train and test the ranking model."""

from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .dataset import FOLDS, assemble, folds, read_base, recorded, vocabulary
from .features import GROUPS
from .ranker import BUILT_IN, Case, Ranker, average, fit


RUNS = 6
CASES = 4000
CHECKS = 1000
REPEAT = 5


def places(cases: list[Case], order) -> list[int]:
    """How many blocks each method tests before it reaches the true cause."""
    return [order(case).index(case.cause) + 1 for case in cases]


def summary(results: list[int]) -> dict:
    return {
        "firstGuessRight": round(sum(place == 1 for place in results) / len(results), 3),
        "averageBlocksTested": round(sum(results) / len(results), 2),
    }


def by_keywords(case: Case) -> list[int]:
    scores = [sum(len(words & GROUPS[head]) / len(case.heads) for head in case.heads) for words in case.blocks]
    return sorted(range(len(scores)), key=lambda index: (-scores[index], index))


def learn_from(base: dict, groups: set[str], extra: list[Case], seed: int, runs: int) -> Ranker:
    known = vocabulary(base, groups, extra)
    return average([
        fit(assemble(base, groups, CASES, seed + 1000 * run) + list(extra) * REPEAT, known, seed=seed + run)
        for run in range(runs)
    ])


def one_fold(fold: int, extra: list[Case] = (), runs: int = RUNS) -> tuple[list[int], list[int], list[int], Ranker]:
    base = read_base()
    assigned = folds(base)
    known = {group for group, number in assigned.items() if number != fold}
    ranker = learn_from(base, known, extra, 100 + fold, runs)
    unseen = assemble(base, set(assigned) - known, CHECKS, 200 + fold)
    return (
        places(unseen, lambda case: ranker.order(case.blocks, case.heads)), places(unseen, by_keywords),
        places(unseen, lambda case: list(range(len(case.blocks)))), ranker,
    )


def full(extra: list[Case] = (), runs: int = RUNS) -> Ranker:
    base = read_base()
    ranker = learn_from(base, set(folds(base)), extra, 1, runs)
    ranker.about = {
        "snippets": len(base["snippets"]), "packages": len(base["packages"]),
        "packageBlocks": sum(len(item["blocks"]) for item in base["packages"]),
        "constructedUpdates": CASES * runs, "confirmedChecks": len(extra),
    }
    return ranker


def train() -> dict:
    """Test on families and packages left out of training, five times over, then train on everything."""
    with ProcessPoolExecutor(max_workers=3) as pool:
        final = pool.submit(full)
        results = list(pool.map(one_fold, range(FOLDS)))
        ranker = final.result()
    ranker.about["test"] = {
        "updates": CHECKS * FOLDS, "model": summary([place for result in results for place in result[0]]),
        "keywordRule": summary([place for result in results for place in result[1]]),
        "fileOrder": summary([place for result in results for place in result[2]]),
        "modelByFold": [summary(result[0])["firstGuessRight"] for result in results],
    }
    ranker.save(BUILT_IN)
    return ranker.about


def retrain(folder: Path, runs: int = RUNS) -> tuple[bool, dict]:
    """Learn from confirmed checks, and keep the new model only if it does at least as well as before."""
    cases = recorded(folder)
    if len(cases) < FOLDS:
        return False, {"confirmedChecks": len(cases), "reason": "Not enough confirmed checks to learn from yet."}
    # One test alone moves by a point or two with the training order, so compare all of them.
    # Each one leaves out a different fifth of the confirmed checks and is tested on it.
    held = [cases[fold::FOLDS] for fold in range(FOLDS)]
    learn = [[case for number, case in enumerate(cases) if number % FOLDS != fold] for fold in range(FOLDS)]
    with ProcessPoolExecutor(max_workers=3) as pool:
        final = pool.submit(full, cases, runs)
        before = pool.map(one_fold, range(FOLDS), [()] * FOLDS, [runs] * FOLDS)
        after = list(pool.map(one_fold, range(FOLDS), learn, [runs] * FOLDS))
        before, final = list(before), final.result()

    def on_known(results) -> dict:
        return summary([place for result in results for place in result[0]])

    def on_new(results) -> int:
        return sum(
            place == 1 for result, unseen in zip(results, held)
            for place in places(unseen, lambda case: result[3].order(case.blocks, case.heads))
        )

    result = {
        "confirmedChecks": len(cases), "before": on_known(before), "after": on_known(after),
        "newChecksRightBefore": on_new(before), "newChecksRightAfter": on_new(after),
    }
    # A difference of a single check says nothing, so it doesn't block the new model.
    better = (
        result["after"]["firstGuessRight"] >= result["before"]["firstGuessRight"] - 0.01
        and result["newChecksRightAfter"] >= result["newChecksRightBefore"] - 1
    )
    if better:
        final.about["retrained"] = result
        final.save(folder / "ranker.json")
    else:
        result["reason"] = "The new model did worse, so the current one stays."
    return better, result
