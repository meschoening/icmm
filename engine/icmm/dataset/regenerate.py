"""Editing a dataset: a protocol whose measured points, interpolation or validation share change
is made afresh.

Its interpolated points are made again and its proposed split redrawn; every other protocol keeps
its points and marks (ADR-0011). One whose points are the same but whose held range moved, as
when Normalize is turned off, has its interpolated points held again and keeps its marks (#683).
"""

from __future__ import annotations

import random
from typing import NamedTuple

from icmm.dataset.checks import DatasetError, Issue, ValueRange, value_range
from icmm.dataset.interpolation import Held, interpolate
from icmm.dataset.model import Dataset, Point, Protocol
from icmm.dataset.split import propose_split


class Regenerated(NamedTuple):
    dataset: Dataset
    held: list[list[Held]]
    """Each protocol's interpolated points held in range as this made them, in its order; none
    for a protocol kept as it was."""


def regenerate(
    before: Dataset | None, after: Dataset, *, rng: random.Random | None = None
) -> Regenerated:
    """`after`, an edit of `before`, with each changed protocol's points and proposal redrawn,
    each proposal at its protocol's validation share.

    A protocol is unchanged when `before` has one with the same points (x and value), the same
    validation share and, while it's on, the same interpolation settings and held range,
    whatever its name or place, so renaming and reordering keep marks. Marks, SD and every other
    setting can change without a redraw. With each match, one prior occurrence is consumed, so
    added duplicates are made afresh. A protocol that matches but for its held range is
    interpolated again and keeps `after`'s marks, since its x are the same. With no `before`, as
    for a dataset just read from a workbook, every protocol is made afresh.
    Raises `DatasetError`, its issues rooted at `("protocols", i)`, when a spline can't be drawn.
    """
    rng = rng or random.Random()
    unchanged = [_signature(protocol) for protocol in before.protocols] if before else []
    protocols: list[Protocol] = []
    held: list[list[Held]] = []
    issues: list[Issue] = []
    for i, protocol in enumerate(after.protocols):
        points, bounds = _signature(protocol)
        if (points, bounds) in unchanged:
            unchanged.remove((points, bounds))
            protocols.append(protocol)
            held.append([])
            continue
        moved = next((s for s in unchanged if s[0] == points), None)
        try:
            made = interpolate(protocol)
        except DatasetError as error:
            issues += [
                Issue(path=("protocols", i, *x.path), message=x.message) for x in error.issues
            ]
            continue
        if moved is not None:
            unchanged.remove(moved)
            protocols.append(_marked_as(made.protocol, protocol))
        else:
            protocols.append(propose_split(made.protocol, rng=rng))
        held.append(made.held)
    if issues:
        raise DatasetError(issues)
    return Regenerated(after.model_copy(update={"protocols": protocols}), held)


def _signature(protocol: Protocol) -> tuple[object, ValueRange | None]:
    """What decides the protocol's points: their x, values and kind, the interpolation settings
    while it's on, and its validation share; then, while interpolation is on, the range its
    interpolated points are held to. An interpolated point that changes is made again."""
    interpolation = protocol.interpolation
    on = interpolation.enabled
    points = sorted((p.x, p.value, p.interpolated) for p in protocol.points)
    return (
        (interpolation if on else None, protocol.validation_share, points),
        value_range(protocol) if on else None,
    )


def _marked_as(made: Protocol, sent: Protocol) -> Protocol:
    """`made` with each point marked as `sent`'s point at its x."""
    marks = {p.x: p.validation for p in sent.points}
    points = [_marked(p, marks.get(p.x, p.validation)) for p in made.points]
    return made.model_copy(update={"points": points})


def _marked(point: Point, validation: bool) -> Point:
    if point.validation == validation:
        return point
    return point.model_copy(update={"validation": validation})
