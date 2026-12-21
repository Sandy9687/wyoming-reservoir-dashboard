# Wyoming reservoir storage dashboard

A live web dashboard that shows how much water is stored in the Bureau of Reclamation's
20 reservoirs in Wyoming today, and how that compares with the 1991 to 2020 range for the
same day of the year.

The dashboard is part of my personal website (folder `projects/wyoming-reservoir-dashboard/`).

## How it works

The project has two parts:

1. **Python ETL (`build_normals.ipynb`, a Jupyter notebook in explained sections).**
   - Finds every Lake/Reservoir location in Wyoming in the Reclamation RISE API.
   - Downloads each reservoir's full daily storage record.
   - For each day of the year, computes the 10th, 25th, 50th, 75th and 90th percentiles of storage over 1991 to 2020.
   - Writes the results to `data/reservoir_normals.json` (about 200 KB). Run it about once a year.
2. **Browser dashboard (`index.html`, `app.js`, `app.css`).**
   - Loads the normals file.
   - Fetches the last 400 days of storage for every reservoir directly from the RISE API, which allows cross-origin requests.
   - Shows:
     - Summary numbers.
     - A Leaflet map with circles sized by storage and colored by percent of median.
     - A ranked bar list.
     - A one-year chart with the normal bands.
     - A sortable data table.

   It needs no server and no API key. A reservoir can be linked directly with `#<location_id>`.

## Choices and limits

- **Basin.** RISE's "unified region" is an administrative area, not a river basin (it puts
  Jackson Lake, on the Snake River, in "Upper Colorado Basin"). The script uses the older
  Reclamation region instead to label each reservoir as Missouri, Green (Colorado) or
  Snake (Columbia) river basin.
- **South Fork Dike is excluded.** It is part of Buffalo Bill Reservoir, so including it would count that water twice.
- **Guernsey has no normals.** Its RISE storage record starts in 2010.
- **Eden has no normals.** Its daily storage values before recent years are empty (null) in RISE.

  Both still show current storage, marked "n/a" for percent of median.
- A day needs at least 20 years of data in 1991 to 2020 to get a normal.
- The browser loads four reservoirs at a time and retries a failed request twice, because the API can reject bursts.

## Data

- U.S. Bureau of Reclamation, Reclamation Information Sharing Environment (RISE):
  https://data.usbr.gov/ (public, no account needed).
- Basemap: USGS The National Map shaded relief. County outlines: U.S. Census Bureau.

## Requirements

Python 3.10 or newer with `requests`, `pandas`, `numpy`, `jupyter` (see `requirements.txt`).
The dashboard itself uses Leaflet 1.9 and plain JavaScript.

```
pip install -r requirements.txt
jupyter nbconvert --to notebook --execute --inplace build_normals.ipynb   # or run the cells in VS Code
python -m http.server 8000   # then open http://localhost:8000/
```
