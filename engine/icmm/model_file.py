"""A start's **Fitted model** as a file a whole-cell model takes as a current's gating (#666,
ADR-0024): CellML 1.0, or code in MATLAB, C++ or Python, as the desktop's **Host engine** writes
it where the user chose.

A file states the model without ICMM's parameterization (ADR-0007): every **Rate** written out
as `exp(c + d * tanh((V + a) / b))` with its own two numbers, one equation per state, and the
**Open probability** as the open state's occupancy. It gives no current: the cell model keeps its
conductance and driving force (ADR-0010). `fitted_model` derives those numbers once, from the
canonical vector, and each writer only spells them in its language, so the four files hold the
same digits.

The code files hold three things and no integrator: `derivatives`, `steady_state` for initial
values at any voltage, and `step`, one backward Euler step. The lab's fits have rates past
10⁷ ms⁻¹, where forward Euler at a cell model's step diverges, so a fixed-step model advances the
occupancies with `step` and any other integrates `derivatives` with a stiff solver. CellML's
tools bring that solver, so its file holds the equations and the occupancies at rest at −80 mV.

Every file is ASCII, so MATLAB and a compiler read it whatever the computer's encoding.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal
from pathlib import Path

import icmm
from icmm.core import Topology
from icmm.dataset import Dataset
from icmm.dataset.model import Peak, measured_steps
from icmm.parameters import canonical
from icmm.wire.export import ExportedRun, ExportedStart
from icmm.wire.simulation import StartFit

V_LOW_MV, V_HIGH_MV = -120.0, 60.0
"""The voltages a file's header looks for the fastest rate between. A rate is monotonic in V, so
its largest value over a range is at one of its ends."""
REST_MV = -80.0
"""Where a CellML file's occupancies start: the model's steady state at this voltage."""


@dataclass(frozen=True)
class Rate:
    """One transition in one direction: ln k(i → j) = c + d · tanh((V + a)/b), k in ms⁻¹."""

    i: int
    j: int
    c: float
    d: float

    @property
    def name(self) -> str:
        return f"k_{self.i}_{self.j}"

    def at(self, x: float) -> float:
        """Its value where the sigmoid is `x`."""
        return math.exp(self.c + self.d * x)


@dataclass(frozen=True)
class FittedModel:
    """What a model file states, as plain numbers."""

    num_states: int
    open_state: int
    a: float
    b: float
    rates: tuple[Rate, ...]
    """Both directions of each edge, in the topology's edge order: i → j, then j → i, i < j."""
    weights: tuple[tuple[float, float], ...]
    """Each state's weight at rest, ln wᵢ = u + v · tanh((V + a)/b); its occupancy is wᵢ / Σw."""

    def sigmoid(self, voltage_mV: float) -> float:
        return math.tanh((voltage_mV + self.a) / self.b)

    def steady_state(self, voltage_mV: float) -> list[float]:
        """The occupancies at rest at `voltage_mV`."""
        x = self.sigmoid(voltage_mV)
        weights = [math.exp(u + v * x) for u, v in self.weights]
        total = sum(weights)
        return [w / total for w in weights]

    def fastest(self) -> tuple[Rate, float, float]:
        """The fastest rate between `V_LOW_MV` and `V_HIGH_MV`: which, its value in ms⁻¹, and the
        voltage it has it at."""
        return max(
            ((r, r.at(self.sigmoid(v)), v) for r in self.rates for v in (V_LOW_MV, V_HIGH_MV)),
            key=lambda found: found[1],
        )


def fitted_model(topology: Topology, raw: Sequence[float]) -> FittedModel:
    """The model `raw` gives `topology`, from its canonical form: each rate's two numbers as
    `icmm.parameters.rates` and the core have them, and each state's pair as its weight at rest,
    which detailed balance makes exact. Raises `ValueError` where b is 0, a step in voltage that
    no file can write as a division."""
    p = canonical(topology, raw)
    if p[-1] == 0:
        raise ValueError("The sigmoid’s b is 0.")
    n = topology.num_states
    rates: list[Rate] = []
    for k, edge in enumerate(topology.edges):
        i, j = sorted(edge)
        e, e_v = p[2 * n + 2 * k], p[2 * n + 2 * k + 1]
        s, s_v = p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]
        rates.append(Rate(i, j, 0.5 * (e + s), 0.5 * (e_v + s_v)))
        rates.append(Rate(j, i, 0.5 * (e - s), 0.5 * (e_v - s_v)))
    weights = tuple((p[2 * i], p[2 * i + 1]) for i in range(n))
    return FittedModel(n, topology.open_state, p[-2], p[-1], tuple(rates), weights)


@dataclass(frozen=True)
class Provenance:
    """What a file's header says of where the model came from."""

    start: str
    """`#214/T12.3 start 37`."""
    dataset: str
    """Its dataset's name, or its id where this platform never had it, and the revision."""
    train_rmse: float | None
    val_rmse: float | None
    icmm: str
    """The version of the ICMM that wrote the file."""
    size_unset: bool | None
    """Whether no protocol compared open probability at its own size, every peak protocol being
    **Normalized**, so the data never set how large O is; `None` where the revision can't be
    read."""


def provenance(
    dataset: Dataset | None, fit: StartFit, start: ExportedStart, run: ExportedRun
) -> Provenance:
    """What the header says of `fit`: its start as the app writes it, its dataset's revision,
    its RMSEs as its worker stored them, and whether its data set how large O is. `dataset` is
    its run's revision, or `None` where this ICMM can't read it."""
    return Provenance(
        start=f"#{fit.run}/T{fit.graph}.{fit.open_state} start {fit.start}",
        dataset=f"{run.dataset_name or fit.dataset_id}, revision {fit.dataset_revision}",
        train_rmse=start.train_rmse,
        val_rmse=start.val_rmse,
        icmm=icmm.__version__,
        size_unset=None if dataset is None else size_unset(dataset),
    )


def size_unset(dataset: Dataset) -> bool:
    """Whether none of the dataset's protocols compares open probability at its own size: only
    a **Peak** that isn't **Normalized** does, since a normalized one is a fraction of the
    largest and a decay time or a time to peak is a time (ADR-0010)."""
    return not any(
        isinstance(p.steps[measured_steps(p.steps)[0]].measure, Peak) and not p.normalized
        for p in dataset.protocols
    )


def identifier(stem: str) -> str:
    """A file's stem as a name MATLAB, Python, C++ and CellML all take: letters, digits and `_`,
    starting with a letter. A stem that already is one stays as it is."""
    if re.fullmatch(r"[A-Za-z][0-9A-Za-z_]*", stem):
        return stem
    name = re.sub(r"[^0-9A-Za-z]+", "_", stem).strip("_")
    return name if name[:1].isalpha() else f"model_{name}".rstrip("_")


def header(m: FittedModel, by: Provenance, *, solver: Sequence[str]) -> list[str]:
    """The lines every file opens with, as its language's comment: where the model came from,
    how to read it, what the cell model supplies, and how small a step forward Euler would
    need, ending with `solver`, the format's own advice.

    Detailed balance makes the generator similar to a symmetric matrix with the same diagonal,
    so its largest eigenvalue is at least its fastest rate, and forward Euler diverges at any
    step above 2 over that rate."""
    rate, speed, voltage = m.fastest()
    scores = [
        f"{label} {value:.6g}"
        for label, value in (("Train RMSE", by.train_rmse), ("Val RMSE", by.val_rmse))
        if value is not None
    ]
    lines = [
        f"A fitted model from ICMM {by.icmm}: {by.start}",
        f"Dataset {by.dataset}." + (f" {', '.join(scores)}." if scores else ""),
        "",
        f"{m.num_states} states, S0 to S{m.num_states - 1}, numbered as in ICMM's topology "
        f"drawing, and {len(m.rates) // 2} transitions.",
        f"O, the open probability, is the occupancy of S{m.open_state}.",
        "Units: V in mV, time in ms, rates in 1/ms.",
        "",
        "This file gives open probability only. The cell model supplies the conductance and",
        "the driving force: I = g * O * (V - E).",
    ]
    if by.size_unset is None:
        lines += [
            "If every peak protocol of the dataset was normalized, the data set the shape of O",
            "and not its size: fit g to your cell's current.",
        ]
    elif by.size_unset:
        lines += [
            "No protocol of the dataset compared open probability at its own size, so the data",
            "set the shape of O and not its size: fit g to your cell's current.",
        ]
    lines += [
        "The rates hold at the recordings' temperature. Nothing scales them with temperature.",
        "",
        f"Between {V_LOW_MV:g} and {V_HIGH_MV:g} mV its fastest rate is {rate.name} = "
        f"{speed:.3g} /ms, at {voltage:g} mV:",
        f"there, forward Euler diverges at any step above {_rounded_up(2 / speed)} ms.",
        *solver,
    ]
    return [_ascii(line) for line in lines]


def _rounded_up(value: float) -> str:
    """`value` to three figures, never below it: a bound stays true as it's printed. Decimal
    holds the float exactly, so no platform's rounding moves the last figure."""
    exact = Decimal(value)
    place = Decimal(1).scaleb(exact.adjusted() - 2)
    return f"{float(exact.quantize(place, rounding=ROUND_CEILING)):.3g}"


def _ascii(text: str) -> str:
    """`text` in ASCII: a name's other characters as `?`."""
    return text.encode("ascii", "replace").decode("ascii")


# --- What the code files share ---------------------------------------------------------------


def _num(value: float) -> str:
    """Every digit, so the file's numbers are the fit's."""
    return repr(float(value))


def _signed(c: float, d: float) -> str:
    """`c + d * x`, the sign of d as its operator."""
    return f"{_num(c)} {'-' if d < 0 else '+'} {_num(abs(d))} * x"


def _sigmoid(m: FittedModel) -> str:
    return f"tanh((V {'-' if m.a < 0 else '+'} {_num(abs(m.a))}) / {_num(m.b)})"


def _flow(m: FittedModel, i: int) -> str:
    """dSᵢ/dt: what flows in from each neighbor, less what flows out."""
    into = [f"{r.name} * S{r.i}" for r in m.rates if r.j == i]
    out = [r.name for r in m.rates if r.i == i]
    leaving = out[0] if len(out) == 1 else f"({' + '.join(out)})"
    return f"{' + '.join(into)} - {leaving} * S{i}"


def _leaving(m: FittedModel, i: int) -> str:
    """The sum of the rates out of state i."""
    return " + ".join(r.name for r in m.rates if r.i == i)


_CODE_SOLVER = (
    "Integrate derivatives with a stiff solver (ode15s, CVODE, LSODA), or advance S with",
    "step, one backward Euler step: stable at any dt, and first order, as forward Euler is.",
)


# --- Python ----------------------------------------------------------------------------------


def write_python(m: FittedModel, by: Provenance, name: str) -> str:
    """A module of the standard library's `math` alone."""
    n = m.num_states
    states = ", ".join(f"S{i}" for i in range(n))
    rates = [f"    {r.name} = exp({_signed(r.c, r.d)})" for r in m.rates]
    out = ['"""', *header(m, by, solver=_CODE_SOLVER), "", "    import " + name, ""]
    out += [
        f"    S = {name}.steady_state(-80.0)       # initial values: at rest at -80 mV",
        f"    dS = {name}.derivatives(V, S)        # dS/dt in 1/ms at V (mV)",
        f"    S = {name}.step(V, S, dt)            # S one dt (ms) later, at V",
        f"    O = {name}.open_probability(S)",
        '"""',
        "",
        "from math import exp, tanh",
        "",
        f"NUM_STATES = {n}",
        f"OPEN_STATE = {m.open_state}",
        "",
        "",
        "def derivatives(V, S):",
        '    """dS/dt in 1/ms at the voltage V (mV), for the occupancies S = [S0, S1, ...]."""',
        f"    {states} = S",
        f"    x = {_sigmoid(m)}",
        "",
        *rates,
        "",
    ]
    out += [f"    dS{i} = {_flow(m, i)}" for i in range(n)]
    out += [f"    return [{', '.join(f'dS{i}' for i in range(n))}]", "", ""]
    out += [
        "def steady_state(V):",
        '    """The occupancies at rest at V (mV): initial values for S."""',
        f"    x = {_sigmoid(m)}",
    ]
    out += [f"    w{i} = exp({_signed(u, v)})" for i, (u, v) in enumerate(m.weights)]
    out += [f"    total = {' + '.join(f'w{i}' for i in range(n))}"]
    out += [f"    return [{', '.join(f'w{i} / total' for i in range(n))}]", "", ""]
    out += [
        "def step(V, S, dt):",
        '    """S one time step dt (ms) later at V (mV), by backward Euler: it solves',
        "    (I - dt * Q) * S_next = S, where dS/dt = Q * S. Stable at any dt, and the total",
        "    occupancy stays what it was.",
        '    """',
        f"    x = {_sigmoid(m)}",
        "",
        *rates,
        "",
        f"    A = [[0.0] * {n} for _ in range({n})]",
    ]
    out += [f"    A[{i}][{i}] = 1.0 + dt * ({_leaving(m, i)})" for i in range(n)]
    out += [f"    A[{r.j}][{r.i}] = -dt * {r.name}" for r in m.rates]
    out += [
        "",
        "    # Gaussian elimination. Each column of A sums to 1 with its diagonal the largest,",
        "    # so it needs no pivoting.",
        "    b = list(S)",
        "    before = sum(b)",
        f"    for k in range({n}):",
        f"        for i in range(k + 1, {n}):",
        "            f = A[i][k] / A[k][k]",
        "            if f != 0.0:",
        f"                for j in range(k, {n}):",
        "                    A[i][j] -= f * A[k][j]",
        "                b[i] -= f * b[k]",
        f"    for i in range({n - 1}, -1, -1):",
        f"        for j in range(i + 1, {n}):",
        "            b[i] -= A[i][j] * b[j]",
        "        b[i] /= A[i][i]",
        "",
        "    # The step keeps the total occupancy; rounding in the solve would let it drift.",
        "    after = sum(b)",
        "    if after != 0.0:",
        "        keep = before / after",
        "        b = [v * keep for v in b]",
        "    return b",
        "",
        "",
        "def open_probability(S):",
        '    """O, from the occupancies S."""',
        "    return S[OPEN_STATE]",
        "",
    ]
    return "\n".join(out)


# --- MATLAB ----------------------------------------------------------------------------------


def write_matlab(m: FittedModel, by: Provenance, name: str) -> str:
    """A function file that answers a struct of the model's functions, since a file's other
    functions can't be called from outside it."""
    n = m.num_states
    rates = [f"{r.name} = exp({_signed(r.c, r.d)});" for r in m.rates]
    out = [f"function model = {name}()"]
    out += [f"% {line}".rstrip() for line in header(m, by, solver=_CODE_SOLVER)]
    out += [
        "%",
        f"%   model = {name}();",
        "%   S = model.steady_state(-80);       % initial values: at rest at -80 mV, a column",
        "%   dS = model.derivatives(V, S);      % dS/dt in 1/ms at V (mV)",
        "%   S = model.step(V, S, dt);          % S one dt (ms) later, at V",
        "%   O = S(model.open_state);",
        "%   [t, S] = ode15s(@(t, S) model.derivatives(V, S), [0 500], S);",
        "",
        f"model.num_states = {n};",
        f"model.open_state = {m.open_state + 1};  % S{m.open_state} is S({m.open_state + 1})",
        "model.derivatives = @derivatives;",
        "model.steady_state = @steady_state;",
        "model.step = @step;",
        "end",
        "",
        "function dS = derivatives(V, S)",
    ]
    out += [f"S{i} = S({i + 1});" for i in range(n)]
    out += [f"x = {_sigmoid(m)};", "", *rates, ""]
    out += [f"dS{i} = {_flow(m, i)};" for i in range(n)]
    out += [f"dS = [{'; '.join(f'dS{i}' for i in range(n))}];", "end", ""]
    out += ["function S = steady_state(V)", f"x = {_sigmoid(m)};"]
    out += [f"w{i} = exp({_signed(u, v)});" for i, (u, v) in enumerate(m.weights)]
    out += [f"w = [{'; '.join(f'w{i}' for i in range(n))}];", "S = w / sum(w);", "end", ""]
    out += [
        "function S = step(V, S, dt)",
        "% Backward Euler: solves (I - dt * Q) * S_next = S, where dS/dt = Q * S.",
        "% The total occupancy stays what it was; rounding in the solve would let it drift.",
        f"x = {_sigmoid(m)};",
        "",
        *rates,
        "",
        f"Q = zeros({n});",
    ]
    out += [f"Q({i + 1}, {i + 1}) = -({_leaving(m, i)});" for i in range(n)]
    out += [f"Q({r.j + 1}, {r.i + 1}) = {r.name};" for r in m.rates]
    out += [
        "before = sum(S);",
        f"S = (eye({n}) - dt * Q) \\ S(:);",
        "if sum(S) ~= 0, S = S * (before / sum(S)); end",
        "end",
        "",
    ]
    return "\n".join(out)


# --- C++ -------------------------------------------------------------------------------------


def write_cpp(m: FittedModel, by: Provenance, name: str) -> str:
    """One header that needs `<cmath>` alone, in a namespace named for the file."""
    n = m.num_states
    guard = f"{name.upper()}_HPP"
    rates = [f"  const double {r.name} = exp({_signed(r.c, r.d)});" for r in m.rates]
    out = [f"// {line}".rstrip() for line in header(m, by, solver=_CODE_SOLVER)]
    out += [
        "//",
        f"//   double S[{name}::num_states], dS[{name}::num_states];",
        f"//   {name}::steady_state(-80.0, S);     // initial values: at rest at -80 mV",
        f"//   {name}::derivatives(V, S, dS);      // dS/dt in 1/ms at V (mV)",
        f"//   {name}::step(V, S, dt);             // S one dt (ms) later, at V",
        f"//   double O = {name}::open_probability(S);",
        "",
        f"#ifndef {guard}",
        f"#define {guard}",
        "",
        "#include <cmath>",
        "",
        f"namespace {name} {{",
        "",
        f"constexpr int num_states = {n};",
        f"constexpr int open_state = {m.open_state};",
        "",
        "// dS/dt in 1/ms at membrane voltage V (mV), for the occupancies S[0..num_states).",
        "inline void derivatives(double V, const double* S, double* dS) {",
        "  using std::exp;",
        "  using std::tanh;",
    ]
    out += [f"  const double S{i} = S[{i}];" for i in range(n)]
    out += [f"  const double x = {_sigmoid(m)};", "", *rates, ""]
    out += [f"  dS[{i}] = {_flow(m, i)};" for i in range(n)]
    out += [
        "}",
        "",
        "// The occupancies at rest at V (mV): initial values for S.",
        "inline void steady_state(double V, double* S) {",
        "  using std::exp;",
        "  using std::tanh;",
        f"  const double x = {_sigmoid(m)};",
    ]
    out += [f"  S[{i}] = exp({_signed(u, v)});" for i, (u, v) in enumerate(m.weights)]
    out += [
        "  double total = 0;",
        "  for (int i = 0; i < num_states; ++i) total += S[i];",
        "  for (int i = 0; i < num_states; ++i) S[i] /= total;",
        "}",
        "",
        "// S one time step dt (ms) later at V (mV), in place, by backward Euler: it solves",
        "// (I - dt * Q) * S_next = S, where dS/dt = Q * S. Stable at any dt, and the total",
        "// occupancy stays what it was.",
        "inline void step(double V, double* S, double dt) {",
        "  using std::exp;",
        "  using std::tanh;",
        f"  const double x = {_sigmoid(m)};",
        "",
        *rates,
        "",
        "  double before = 0;",
        "  for (int i = 0; i < num_states; ++i) before += S[i];",
        "",
        "  double A[num_states][num_states] = {};",
    ]
    out += [f"  A[{i}][{i}] = 1.0 + dt * ({_leaving(m, i)});" for i in range(n)]
    out += [f"  A[{r.j}][{r.i}] = -dt * {r.name};" for r in m.rates]
    out += [
        "",
        "  // Gaussian elimination. Each column of A sums to 1 with its diagonal the largest,",
        "  // so it needs no pivoting.",
        "  for (int k = 0; k < num_states; ++k) {",
        "    for (int i = k + 1; i < num_states; ++i) {",
        "      const double f = A[i][k] / A[k][k];",
        "      if (f == 0.0) continue;",
        "      for (int j = k; j < num_states; ++j) A[i][j] -= f * A[k][j];",
        "      S[i] -= f * S[k];",
        "    }",
        "  }",
        "  for (int i = num_states - 1; i >= 0; --i) {",
        "    for (int j = i + 1; j < num_states; ++j) S[i] -= A[i][j] * S[j];",
        "    S[i] /= A[i][i];",
        "  }",
        "",
        "  // The step keeps the total occupancy; rounding in the solve would let it drift.",
        "  double after = 0;",
        "  for (int i = 0; i < num_states; ++i) after += S[i];",
        "  if (after != 0) {",
        "    for (int i = 0; i < num_states; ++i) S[i] *= before / after;",
        "  }",
        "}",
        "",
        "// O, from the occupancies S.",
        "inline double open_probability(const double* S) { return S[open_state]; }",
        "",
        f"}}  // namespace {name}",
        "",
        f"#endif  // {guard}",
        "",
    ]
    return "\n".join(out)


# --- CellML 1.0 ------------------------------------------------------------------------------


def _cn(value: float, units: str = "dimensionless") -> str:
    """A number with its units. MathML writes a power of ten as `<sep/>`, never as `e`."""
    text = _num(value)
    if "e" in text:
        mantissa, exponent = text.split("e")
        return f'<cn cellml:units="{units}" type="e-notation">{mantissa}<sep/>{int(exponent)}</cn>'
    return f'<cn cellml:units="{units}">{text}</cn>'


def _apply(operator: str, *operands: str) -> str:
    return f"<apply><{operator}/>{''.join(operands)}</apply>"


def _ci(name: str) -> str:
    return f"<ci>{name}</ci>"


def _equation(left: str, right: str) -> str:
    return f"      {_apply('eq', left, right)}"


def write_cellml(m: FittedModel, by: Provenance, name: str) -> str:
    """A CellML 1.0 model of three components: `environment` for time, `membrane` for a voltage
    to replace with the cell model's own, and the model itself, named for the file. Every number
    carries its units, so a strict units check passes."""
    n = m.num_states
    rest = m.steady_state(REST_MV)
    solver = (
        "Integrate it with a stiff solver, as CVODE in OpenCOR and Myokit is.",
        "",
        f"The states start at rest at {REST_MV:g} mV. Connect your cell model's membrane voltage",
        f"to {name}.V in place of the membrane component's, and read {name}.O.",
    )
    # A comment can't hold `--`; no line the header writes has one, but a name could.
    lines = header(m, by, solver=solver)
    comment = [f"  {re.sub('-(?=-)', '- ', line)}".rstrip() for line in lines]
    out = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        "<!--",
        *comment,
        "-->",
        f'<model name="{name}" xmlns="http://www.cellml.org/cellml/1.0#"'
        ' xmlns:cellml="http://www.cellml.org/cellml/1.0#">',
        '  <units name="ms"><unit prefix="milli" units="second"/></units>',
        '  <units name="mV"><unit prefix="milli" units="volt"/></units>',
        '  <units name="per_ms"><unit prefix="milli" units="second" exponent="-1"/></units>',
        '  <component name="environment">',
        '    <variable name="time" units="ms" public_interface="out"/>',
        "  </component>",
        '  <component name="membrane">',
        f'    <variable name="V" units="mV" initial_value="{_num(REST_MV)}"'
        ' public_interface="out"/>',
        "  </component>",
        f'  <component name="{name}">',
        '    <variable name="time" units="ms" public_interface="in"/>',
        '    <variable name="V" units="mV" public_interface="in"/>',
        '    <variable name="O" units="dimensionless" public_interface="out"/>',
        '    <variable name="x" units="dimensionless"/>',
    ]
    out += [f'    <variable name="{r.name}" units="per_ms"/>' for r in m.rates]
    out += [
        f'    <variable name="S{i}" units="dimensionless" initial_value="{_num(rest[i])}"/>'
        for i in range(n)
    ]
    out += ['    <math xmlns="http://www.w3.org/1998/Math/MathML">']
    voltage = _apply("divide", _apply("plus", _ci("V"), _cn(m.a, "mV")), _cn(m.b, "mV"))
    out += [_equation(_ci("x"), _apply("tanh", voltage))]
    for r in m.rates:
        exponent = _apply("plus", _cn(r.c), _apply("times", _cn(r.d), _ci("x")))
        rate = _apply("times", _cn(1.0, "per_ms"), _apply("exp", exponent))
        out += [_equation(_ci(r.name), rate)]
    for i in range(n):
        into = [_apply("times", _ci(r.name), _ci(f"S{r.i}")) for r in m.rates if r.j == i]
        out_rates = [_ci(r.name) for r in m.rates if r.i == i]
        gain = into[0] if len(into) == 1 else _apply("plus", *into)
        leaving = out_rates[0] if len(out_rates) == 1 else _apply("plus", *out_rates)
        flow = _apply("minus", gain, _apply("times", leaving, _ci(f"S{i}")))
        rate_of_change = f"<apply><diff/><bvar><ci>time</ci></bvar><ci>S{i}</ci></apply>"
        out += [_equation(rate_of_change, flow)]
    out += [
        _equation(_ci("O"), _ci(f"S{m.open_state}")),
        "    </math>",
        "  </component>",
        "  <connection>",
        f'    <map_components component_1="environment" component_2="{name}"/>',
        '    <map_variables variable_1="time" variable_2="time"/>',
        "  </connection>",
        "  <connection>",
        f'    <map_components component_1="membrane" component_2="{name}"/>',
        '    <map_variables variable_1="V" variable_2="V"/>',
        "  </connection>",
        "</model>",
        "",
    ]
    return "\n".join(out)


Writer = Callable[[FittedModel, Provenance, str], str]

WRITERS: dict[str, Writer] = {
    ".cellml": write_cellml,
    ".m": write_matlab,
    ".hpp": write_cpp,
    ".py": write_python,
}
"""Each format's writer, by the ending of the file's name."""


def writer_of(path: Path) -> Writer | None:
    """The writer a file's name asks for by its ending; `None` for any other ending."""
    return WRITERS.get(path.suffix.lower())


def model_text(m: FittedModel, by: Provenance, path: Path) -> str:
    """The file's text, in the format `path`'s ending names (`writer_of` isn't `None`), its
    model named for the file."""
    writer = writer_of(path)
    assert writer is not None
    return writer(m, by, identifier(path.stem))
