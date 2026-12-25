"""Rank changed blocks with a model trained on Aegis's own kind of data. It never sees or sets a verdict."""

from collections import defaultdict
from dataclasses import dataclass, field
import json
import logging
from math import exp, isfinite, sqrt
from pathlib import Path
from random import Random

from ..attribution import Change
from .features import block_words, heads, is_document, language


log = logging.getLogger(__name__)
VERSION = 1
BUILT_IN = Path(__file__).with_name("ranker.json")
SHARED = "any"


@dataclass
class Case:
    """One update: the words in each changed block, what was seen, and which block caused it."""

    blocks: list[frozenset[str]]
    heads: tuple[str, ...]
    cause: int


@dataclass
class Ranking:
    order: list[int]
    clues: dict[int, list[str]]
    trained_on: dict


def readable(changes: list[Change]) -> dict[int, frozenset[str]]:
    """The words in each block of code, by block number. Empty if any code is in another language."""
    result = {}
    for number, change in enumerate(changes, 1):
        kind = language(change.file)
        if kind is not None:
            result[number] = block_words(change.patch, kind)
        elif not is_document(change.file):
            return {}
    return result


@dataclass
class Ranker:
    weights: dict[str, dict[str, float]]
    about: dict = field(default_factory=dict)

    def score(self, words: frozenset[str], seen: tuple[str, ...]) -> float:
        shared = self.weights.get(SHARED, {})
        total = sum(shared.get(word, 0.0) for word in words)
        for head in seen:
            table = self.weights.get(head, {})
            total += sum(table.get(word, 0.0) for word in words) / len(seen)
        return total

    def order(self, blocks: list[frozenset[str]], seen: tuple[str, ...]) -> list[int]:
        scores = [self.score(words, seen) for words in blocks]
        return sorted(range(len(blocks)), key=lambda index: (-scores[index], index))

    def clues(self, words: frozenset[str], seen: tuple[str, ...], limit: int = 4) -> list[str]:
        """The words that raised this block's score the most."""
        value = {word: self.score(frozenset((word,)), seen) for word in words if not word.startswith(("<", "-"))}
        best = sorted(value, key=lambda word: (-value[word], word))
        return [word for word in best[:limit] if value[word] > 0]

    def rank(self, changes: list[Change], rules: set[str]) -> Ranking | None:
        """Rank real changed blocks. Returns None for languages or behaviors the model wasn't trained on."""
        seen = heads(rules)
        code = readable(changes)
        if len(changes) < 2 or not seen or not code:
            return None
        numbers = list(code)
        order = [numbers[index] for index in self.order(list(code.values()), seen)]
        clues = {number: self.clues(code[number], seen) for number in order}
        # Documents go last. They can still matter, so they are tested too.
        order += [number for number in range(1, len(changes) + 1) if number not in code]
        return Ranking(order, clues, self.about)

    def save(self, path: Path) -> None:
        weights = {
            head: {word: round(value, 3) for word, value in sorted(table.items())}
            for head, table in sorted(self.weights.items())
        }
        path.parent.mkdir(parents=True, exist_ok=True)
        pending = path.with_suffix(".tmp")
        pending.write_text(
            json.dumps({"version": VERSION, "about": self.about, "weights": weights}, separators=(",", ":"), ensure_ascii=True) + "\n",
            encoding="utf-8",
        )
        pending.replace(path)

    @classmethod
    def read(cls, path: Path) -> "Ranker":
        data = json.loads(path.read_text(encoding="utf-8"))
        if data["version"] != VERSION:
            raise ValueError("The model file has a different version.")
        weights = {head: {word: float(value) for word, value in table.items()} for head, table in data["weights"].items()}
        if not all(isfinite(value) for table in weights.values() for value in table.values()):
            raise ValueError("The model file has invalid numbers.")
        return cls(weights, data["about"])


def load(folder: Path | None = None) -> Ranker | None:
    """Use the model retrained on this machine if there is one, then the one that ships with Aegis."""
    for path in ([folder / "ranker.json"] if folder else []) + [BUILT_IN]:
        try:
            if path.is_file():
                return Ranker.read(path)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
            log.warning("Skipped the ranking model at %s: %s", path, type(exc).__name__)
    return None


def average(rankers: list[Ranker], smallest: float = 0.1) -> Ranker:
    """Average models trained on different updates, then drop the words that hardly count.

    One run depends on the order of its training data. Averaging evens that out, and the result is still one model.
    """
    total: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for ranker in rankers:
        for head, table in ranker.weights.items():
            for word, value in table.items():
                total[head][word] += value / len(rankers)
    return Ranker({
        head: {word: value for word, value in table.items() if abs(value) >= smallest} for head, table in total.items()
    })


def fit(cases: list[Case], vocabulary: set[str], epochs: int = 5, rate: float = 0.2, decay: float = 1e-3, seed: int = 7) -> Ranker:
    """Conditional logistic regression: raise the true cause above the other blocks in the same update.

    Trained by stochastic gradient descent with AdaGrad steps and weight decay.
    """
    rng = Random(seed)
    weights: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    history: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    prepared = [([tuple(sorted(words & vocabulary)) for words in case.blocks], case.heads, case.cause) for case in cases]
    for _ in range(epochs):
        rng.shuffle(prepared)
        for blocks, seen, cause in prepared:
            tables = [(SHARED, 1.0)] + [(head, 1 / len(seen)) for head in seen]
            scores = [sum(share * sum(map(weights[head].__getitem__, words)) for head, share in tables) for words in blocks]
            top = max(scores)
            chances = [exp(score - top) for score in scores]
            total = sum(chances)
            slope: dict[str, float] = defaultdict(float)
            for index, words in enumerate(blocks):
                push = chances[index] / total - (index == cause)
                if abs(push) > 1e-4:
                    for word in words:
                        slope[word] += push
            for head, share in tables:
                table, past = weights[head], history[head]
                for word, amount in slope.items():
                    if amount:
                        step = share * amount + decay * table[word]
                        past[word] += step * step
                        table[word] -= rate * step / (sqrt(past[word]) + 1e-6)
    return Ranker({head: dict(table) for head, table in weights.items()})
