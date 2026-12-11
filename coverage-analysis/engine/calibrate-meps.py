"""Build the 2024 MEPS spending calibration from AHRQ's HC-256 ASCII ZIP."""

import argparse
import json
from collections import defaultdict
from zipfile import ZipFile


SOURCE = {
    "dataset": "AHRQ Medical Expenditure Panel Survey HC-256, 2024 Full Year Consolidated Data File",
    "url": "https://meps.ahrq.gov/data_stats/download_data_files_detail.jsp?cboPufNumber=HC-256",
    "documentation": "https://meps.ahrq.gov/data_stats/download_data/pufs/h256/h256doc.shtml",
    "download": "https://meps.ahrq.gov/data_files/pufs/h256/h256dat.zip",
    "fields": {
        "age": "AGE24X, falling back to AGELAST for negative values",
        "employment": "EMPST53H, values 1 and 2 for ages 18–64",
        "spending": "TOTEXP24, total healthcare expenditures across payers in nominal 2024 dollars",
        "weight": "PERWT24F, final person weight; use positive weights only",
    },
    "method": "Within each age band, sort by spending and split survey weight into equal strata. Each amount is its stratum's weighted mean, rounded to cents.",
    "longitudinalReference": "https://meps.ahrq.gov/mepsweb/data_stats/download_data_files_detail.jsp?cboPufNumber=HC-257",
}
STRATA = 500
AGE_CEILINGS = (17, 34, 44, 54, 64, 120)
# Zero-based, end-exclusive slices from AHRQ's HC-256 Stata input statements.
FIELDS = ((191, 193), (193, 195), (1868, 1870), (3194, 3201), (4598, 4610))


def weighted_stratum_means(records):
    ordered = sorted(records)
    # Integer weights in survey-weight units of 0.000001, multiplied by STRATA
    # so both stratum boundaries and overlaps can be computed exactly.
    stratum_weight = sum(weight for _, weight in ordered)
    position = 0
    stratum_end = stratum_weight
    weighted_spending = 0
    for spending, weight in ordered:
        record_end = position + weight * STRATA
        while record_end >= stratum_end:
            weighted_spending += spending * (stratum_end - position)
            cents = (weighted_spending * 200 + stratum_weight) // (2 * stratum_weight)
            yield cents / 100
            position = stratum_end
            stratum_end += stratum_weight
            weighted_spending = 0
        weighted_spending += spending * (record_end - position)
        position = record_end


def spending_bands(archive_path):
    bands = defaultdict(list)
    with ZipFile(archive_path) as archive, archive.open("h256.dat") as records:
        for record in records:
            age, last_age, employment, spending, weight = (float(record[start:end]) for start, end in FIELDS)
            if weight <= 0:
                continue
            age = age if age >= 0 else last_age
            if 18 <= age <= 64 and employment not in (1, 2):
                continue
            if age < 0 or spending < 0:
                raise ValueError("Missing age or spending on an eligible record")
            ceiling = next(ceiling for ceiling in AGE_CEILINGS if age <= ceiling)
            bands[ceiling].append((int(spending), round(weight * 1_000_000)))
    return {ceiling: list(weighted_stratum_means(bands[ceiling])) for ceiling in AGE_CEILINGS}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", help="AHRQ HC-256 ASCII ZIP")
    arguments = parser.parse_args()
    print(json.dumps({"source": SOURCE, "amountsByAge": spending_bands(arguments.archive)}, ensure_ascii=False))
