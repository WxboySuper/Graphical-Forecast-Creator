# Weather generation

`server/weather` contains weather-generation and Auto-TSTM support code. It
normalizes upstream or model inputs into server contracts before they reach
the API response.

Keep generation deterministic where possible, validate input at the boundary,
and test malformed, stale, empty, and upstream-failure cases with fixtures.

CI runs the generator's Python tests separately from the Node API tests. To run
them locally, install `server/requirements.txt` in a Python 3.13 virtual
environment, then run this command from the repository root:

```sh
python -m unittest discover -s server/weather -p 'test_*.py' -v
```

These tests use local arrays and fixtures and do not download forecast data.

`generate_tstm.py` reads the SPC REFS calibrated thunder product
(`spc_post.<YYYYMMDD>/refsct/`, cycles 00/06/12/18Z to +60h) and decodes
JPEG2000 GRIB2 with cfgrib/ecCodes. The pip ecCodes wheel on Windows cannot
decode these files. For a local live run on Windows, use an isolated
conda-forge environment (nothing global):

```powershell
conda create -y -p "$env:TEMP\refs-env" --override-channels -c conda-forge python=3.11 cfgrib eccodes numpy scikit-image shapely xarray
& "$env:TEMP\refs-env\python.exe" server\weather\generate_tstm.py --ingestion-mode
```

On Linux, install the system ecCodes with JPEG support (`libeccodes-dev`)
and set `FINDLIBS_DISABLE_PACKAGE=yes` and `FINDLIBS_DISABLE_PYTHON=yes`, as
the mesoscale ingest workflow does. See
`docs/operations/auto-tstm-operations.md` for the product layout.
