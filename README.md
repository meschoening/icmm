<h1><img src="docs/readme/icon.png" width="60" height="60" align="absmiddle" alt=""> ICMM</h1>

**Ion Channel Model Maker** is a desktop app that fits Markov-state models of ion channels to patch-clamp data.

[**Download the latest release**](https://github.com/meschoening/icmm/releases/latest) · [Install](#install) · [Try the example](#try-it-with-the-example-workbook) · [Cite](#cite-icmm)

You bring measurements such as conductance–voltage, inactivation, recovery and time to peak as an Excel workbook. ICMM searches many candidate state graphs with CMA-ES and ranks the models it finds by how well they predict data held back for validation. The result is the best model for your data. It is a state graph with fitted, voltage-dependent rates that takes the place of a current's gating, such as I<sub>Kr</sub> or I<sub>Na</sub>, in a whole-cell cardiomyocyte model.

A fit runs on your own computer, or on a SLURM cluster you reach over SSH. Your runs keep going when you close the app.

## How a fit goes

### 1. Bring your measurements

New dataset reads your workbook, one sheet per protocol, and draws each protocol's points beside the voltage command ICMM will simulate. You choose which points to hold back for validation. If no template matches a protocol, you build it step by step in the Protocol builder. To try it first, use the [example workbook](#try-it-with-the-example-workbook).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/dataset-dark.png">
  <img src="docs/readme/dataset-light.png" alt="A dataset's page: a G/V activation protocol with its settings, its measured points with error bars, and its voltage command.">
</picture>

### 2. Search a space of models

A Config sets the search: a number of states from 3 to 16, every state graph of that size or a sample of them, and how many CMA-ES starts each topology gets. A topology is a state graph with one of its states as the open state, and ICMM tries each state as the open state. A run's page shows what is fitting now, what goes next, and when it should end.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/run-dark.png">
  <img src="docs/readme/run-light.png" alt="A running run's page: 37 of 120 topologies done, the starts running on this computer now, a grid with one square per topology, and a chart of progress toward its estimated end.">
</picture>

### 3. See whether the starts agree

ICMM fits each topology from many random starts. A topology's page draws the state graph and where every start ended, so you can see whether many starts reached the best fit or only one did.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/topology-dark.png">
  <img src="docs/readme/topology-light.png" alt="A topology's page: its 11-state graph with the open state filled, and a dot plot of where its 100 starts ended, 21 of them within 1 % of the best.">
</picture>

### 4. Look at a model's fit

A start's page draws the model's curve through your points, protocol by protocol, with the train and validation RMSE of each. A start that is still running shows its best fit so far.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/fit-dark.png">
  <img src="docs/readme/fit-light.png" alt="A fitted model's page in ICMM. Its train and validation RMSE sit above five small charts, one per protocol, each drawing the model's curve through the measured points.">
</picture>

### 5. Compare candidates

Pick a few models and Compare draws each one's curve over the same points, protocol by protocol, with its validation RMSE for each. It also shows how far each model's parameters spread across its topology's ten best starts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/compare-dark.png">
  <img src="docs/readme/compare-light.png" alt="Compare: three fitted models drawn over the same five protocols, with each one's validation RMSE per protocol below.">
</picture>

### 6. Put the best model in a cell

Results ranks every topology from every run on a dataset by validation RMSE. The top row is the best model for your data. Open its best start and **Export** writes the model as CellML, MATLAB, C++ or Python. The file holds each transition's rate as an equation in voltage with its fitted values, and one equation per state. It gives the open probability, and the cell model keeps its own conductance and driving force. The ranking exports as CSV and a comparison's figures as SVG.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/results-dark.png">
  <img src="docs/readme/results-light.png" alt="Results: 133 topologies from 8 runs on one dataset, ranked by validation RMSE, with the best at the top.">
</picture>

## Install

Download the installer for your computer from the [latest release](../../releases/latest).

| System | Installer | Needs |
|---|---|---|
| Mac with Apple silicon | `…arm64…dmg` | macOS 13.3 or later |
| Mac with an Intel processor | `…x64…dmg` | macOS 13.3 or later |
| Windows | `…windows….exe` | Windows 10 22H2 or Windows 11, 64-bit |
| Linux | `…linux….deb` | Ubuntu 22.04 or later, or Debian 12 or later, 64-bit, with `libwebkit2gtk-4.1-0` 2.50 or later |

**macOS.** Open the DMG and drag ICMM into Applications. It's signed and notarized, so it opens like any other app.

**Windows.** Run the installer. It isn't signed yet, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**. It installs for your user only and needs no administrator rights.

**Linux.** Install the package with apt, which also installs what it depends on:

```sh
sudo apt install ./icmm_*.deb
```

## Try it with the example workbook

[`examples/ItoDataset.xlsx`](examples/ItoDataset.xlsx) is a small dataset you can fit right away. Copy its layout for your own data. It holds the transient outward potassium current (Ito) measurements from the Silva lab's [dataset interpolation study](https://github.com/silvalab/markov_dataset_interpolation).

Each sheet is one protocol:

| Sheet | Protocol | Columns |
|---|---|---|
| `gv` | Conductance–voltage (activation) | `V`, `G`, `SD`, `V0` |
| `ssi` | Steady-state inactivation | `V`, `G`, `SD`, `V0`, `V1` |
| `rec` | Recovery from inactivation | `T`, `G`, `SD`, `V0`, `V1` |
| `tauD90` | Decay time, from the peak to 90 % of it | `V`, `T`, `SD`, `V0` |
| `peak` | Time to peak | `V`, `T`, `SD`, `V0` |

Each row is one measured point: the swept value (a voltage `V` in mV, or recovery's gap `T` in ms), the measurement (`G`, a fraction of the largest, or a time `T` in ms) and its standard deviation (`SD`). `V0` is the holding potential and `V1` the test pulse, in mV, given once on the first row.

Download it, then in ICMM choose **New dataset** and **Choose workbook…**, and pick the file. ICMM matches each sheet to its protocol by the sheet's name and columns. One setting isn't in the workbook. ICMM measures a decay time from the peak to 37 % of it unless you say otherwise, so on the Protocols step set `tauD90`'s **Window** to **Other…**, 100 → 90 %.

## Using a cluster

ICMM reaches a cluster through SSH and runs its fits as SLURM jobs. On the cluster it needs only your account and a folder on storage the compute nodes share. It brings its own Python. Add it in Settings → Compute platforms with its login host and your user name.

## Report a problem

Use **Report a problem…** in Settings → General. It saves a plain-text report in your Downloads folder and opens this repository's issue form with the versions filled in. The report writes user names as `user` and leaves out keys, passwords and dataset contents. Read it over, attach it and submit.

You can also [open an issue](../../issues/new/choose) yourself.

## Cite ICMM

If you use ICMM in your research, please cite it. [CITATION.cff](CITATION.cff) has the details, and GitHub's **Cite this repository** button turns them into APA or BibTeX.

ICMM is developed in the Silva lab at Washington University in St. Louis.

## Source and license

This repository holds the source of each release, from which its installers are built. ICMM is BSD 3-Clause licensed. See [LICENSE](LICENSE).
