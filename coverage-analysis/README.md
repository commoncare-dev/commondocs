# Coverage analysis

A premium is the price of transferring risk. Use this tool to compare what insurance, medical cost sharing, and direct pay cost a household, what each option will pay under its terms, and what the household would still owe in a bad year.

We give each option the same synthetic bills and prices to isolate the effect of its payment terms. We publish the assumptions and run [checks you can reproduce](analysis.test.mjs), including cases where a payout cap shifts costs back to the household. A household’s actual bills, prices, and payment outcomes depend on its circumstances.

Those modeling choices are why we take financial independence seriously. CommonCare never accepts or pays commissions or kickbacks and turns down compensation tied to referrals, placement, or enrollment. We charge disclosed fees for software and administration. [CommonCare’s compensation policy](../README.md#3--a-pluggable-ecosystem-of-specialists)

Start with the [example request](example.json), then substitute verified household prices and benefit terms. Use the [AI interpretation guide](AI-instructions.md) to explain the results and what can change the decision.

## Run the comparison

From the root of a CommonDocs checkout, with Node.js 22 or later:

```sh
node coverage-analysis/run-analysis.mjs coverage-analysis/example.json
node coverage-analysis/run-analysis.mjs - < coverage-analysis/example.json
node --test coverage-analysis/analysis.test.mjs
```

The CLI writes the report as JSON. It runs locally with no installation, network calls, accounts, or API keys. An integration can import `analyzeCoverage(request)` from [analyze.mjs](analyze.mjs). The public input starts where a Shop already has normalized options. Obtain prices and terms separately. Provide only ages and normalized financial terms. Names in the `options` list are coverage labels.

## Build the request

| Field | Meaning |
| --- | --- |
| `ages` | Whole-year ages from 0 through 120, primary member first. Member order affects allocation. Include only people covered by the compared options. |
| `options` | Options that cover the same people. Supply `[]` for the direct-pay bill distribution alone. |
| `seed` | Optional unsigned 32-bit integer, default 27. Keep it and the age order fixed when changing terms. |
| `useTaxCredits` | Optional boolean, default false. Substitutes a supplied `monthlyPremiumWithTaxCredits` where present. Other options stay at gross price. Run both pricing modes when eligibility is uncertain. |
| `scenario` | Optional `{ "bills": 150000, "events": 2 }`. Use household bills from $0 to $2 million and an event count from 1 to 20. Bills are split evenly among household members, with equal event splits for the primary member. |
| `deductibleComparison` | Optional array of two distinct `source:id` keys. Reports the difference in annual prices and modeled household payments for two ranked options with different annual individual deductibles. |
| `exclusionScenario` | Optional `{ "optionKey": "private:sharing", "excludedPercent": 25 }`. Sets aside 0–100% (whole percent) of each year's bills for that option, outside all accumulators. At 100%, the household bears all simulated bills plus the fixed price. This is a stress case with no payment, with no probability assigned. |

Each option has a unique combination of `source` and `id`, a display `name`, a `type` and a household `monthlyPremium` in USD. Use a simple token for the ID. Types are `aca` (ACA-compliant insurance), `mm` (other major medical), `hs` (health sharing), and `eb` (excepted benefits). Source `healthsherpa` activates the existing Marketplace medical-copay approximation for `aca` options. Source `private` uses the regular cost-sharing calculation. These are model inputs, so verify the actual product classification and terms separately.

- Enter `costSharing.individualDeductible`, `individualMax`, and the household's `coinsurance` fraction (e.g. `0.25` for 25%). For a family using annual terms, include `familyDeductible` and `familyMax`. `familyDeductibleType` defaults to `embedded`; use `aggregate` when the contract specifies a combined deductible.
- For `perEvent: true`, the engine applies the individual threshold and member-payment limit separately to each event. It splits the primary member's bills across events and treats each other member's total as a single event. The annual family deductible and member-payment maximum are bypassed in this mode.
- `individualCap` and `familyCap` limit what the option contributes over the **year**. Enter an annual payout limit only if the option has one. Amounts over the caps stay with the household. A per-need or lifetime payout limit requires separate analysis. `individualMax` on a sharing option is a parameter for modeled eligible bills, with its meaning set by the actual program terms. Avoid treating it as a guarantee of maximum household liability.
- `details.benefits` optionally accepts entries like `{ "label": "primary care", "value": "$35 copay; deductible does not apply" }`. The Marketplace approximation recognizes simple fixed medical copays, including those marked `after deductible`. It skips prescription entries and compound terms such as daily copays plus coinsurance. Per-event options and options with annual payout caps use the regular cost-sharing calculation.
- Omit `costSharing` if you only have the price. A multi-person annual option with missing family terms also stays visible with its quoted price and an `unrankedReason`. Unsupported terms should be discussed separately. An optional comparison that cannot be calculated returns `null`.

## Read the report

| Field | Meaning |
| --- | --- |
| `annualBills`, `averageUninsured`, `p95Uninsured`, `worstUninsured` | The shared synthetic bills and direct-pay baseline at those same prices. The baseline has zero recurring price. |
| `annualPremium`, `quotedMonthlyPremium`, `pricingBasis` | The modeled fixed annual price, the gross monthly price from the request, and the price basis actually applied. For sharing, the fixed price represents contributions and any recurring fees included in the input. |
| `annualTotals`, `average`, `p95AnnualCost`, `worst` | Fixed price plus modeled household payments for each bill year, their mean, nearest-rank 95th percentile and highest sampled total. Corresponding indices share the same bills across options. |
| `cheaperYears` | Number of sampled years strictly cheaper than the direct-pay baseline. Divide by `years` for the modeled frequency. |
| `distribution`, `bands` | Spending concentration among the highest and lowest bill years, and counts by bill-size band. Each plan's `bands` has the mean all-in cost for those same bands. The final band has no upper bound. An empty band has a null plan mean. |
| `riskPool` | Mean simulated payment by the option, share of modeled bills paid (0–1), and price per percentage point or dollar paid when defined. CMS actuarial value uses a standard population and essential health benefits. [CMS methodology](https://www.cms.gov/files/document/revised-final-2026-av-calculator-methodology-002pdf.pdf) |
| `plans[].scenario`, `exclusionScenario` | All-in cost at specified bills and event count, and the separate result of stress-testing exclusions across the sampled years. When a bill scenario is supplied, the list sorts by that scenario. Otherwise it sorts by average. |

The [worked example](AI-instructions.md#what-the-example-shows) shows how the ranking changes between the average simulated year and a $150,000 bill scenario, using the same prices for all three options.

## Stress-test the pool

```sh
node coverage-analysis/run-catastrophic-stress.mjs
```

This runs the same Shop math at $200,000, $500,000, and $1 million of eligible annual bills. It replaces a specified count of ordinary member-years with catastrophic member-years in a pool of 100,000, keeps total premiums fixed, and reports where claims first exceed premiums. The built-in counts are sensitivity cases. Supply a different analysis JSON with a single member age and a positive gross premium to test another design. Add a `source:id` argument when the request contains more than one modeled insurance option. [Worked pool stress test](AI-instructions.md#when-catastrophic-claims-overwhelm-premiums)

## Model scope and provenance

**What we measure.** The engine applies each option’s financing rules to the same set of medical bills at the same underlying prices. It estimates how much of a given bill the household retains and adds the recurring price. The comparison assumes the care occurs at the amounts supplied and that expenses assigned to the option are eligible and paid under the modeled terms. Networks, coding, service prices, utilization, drug coverage, prior authorization, denial, appeals, and time to payment can all change a real outcome. Evaluate those using verified prices, governing terms, and payment records. A same-bills direct-pay baseline holds price constant to isolate financing. A provider’s actual cash quote can differ. [Guide to payment rules and recourse](AI-instructions.md#what-enforceable-coverage-means-in-practice)

**Where the bills come from.** Shop model v4 uses survey-weighted 2024 MEPS total healthcare expenditures in nominal 2024 dollars. These are payments across payers, including amounts paid by patients. The six age bands are 0–17, 18–34, 35–44, 45–54, 55–64, and 65+. For ages 18–64 we include people recorded as employed or with a job to return to at the final survey round for that year. The other age bands include everyone surveyed with a positive person weight. The resulting spending profile is a national benchmark. A particular household’s allowed amounts, cash prices, and use of care can differ. [AHRQ 2024 MEPS consolidated file](https://meps.ahrq.gov/data_stats/download_data_files_detail.jsp?cboPufNumber=HC-256) · [Calibration settings and source fields](engine/model.json)

**How the scenarios are built.** We sort each age band by spending and split the weighted population into 500 equally weighted groups. Each group contributes its weighted mean, including zero where the group has no spending. The seed shuffles the 500 amounts separately for each household member before combining them into one-year scenarios. This preserves each member’s full age-band spending distribution across seeds while varying how household members’ bills line up. Event counts and splits are separate model assumptions. For example, among employed 35–44-year-olds, the survey-weighted mean was $6,126, the median was $1,137, 18.9% had zero spending, and the top 5% accounted for 54.8% of spending. The modeled age-40 results are $6,126, $1,138, 18.8%, and 54.8%, respectively.

**What the tail represents.** Each high-spending scenario uses the average within its survey stratum, so the maximum scenario can differ from the largest observed expenditure. Use the separate scenario input (up to $2 million) or the pool stress test to examine specific larger liabilities. The scenario assigns no probability to a bill amount. The 500 scenarios represent alternative outcomes for one year at the supplied ages. MEPS longitudinal data show that about 41% of employed adults ages 35–44 in the top spending decile in 2023 stayed in that decile in 2024, using longitudinal survey weights. Estimating consecutive expensive years would require modeling that persistence. [AHRQ 2023–2024 MEPS longitudinal file](https://meps.ahrq.gov/mepsweb/data_stats/download_data_files_detail.jsp?cboPufNumber=HC-257)

The [Shop projection](engine/project-costs.mjs) mirrors the CommonCare 2.0 engine with local import paths. The [model settings](engine/model.json) carry the shared calculation fields. To reproduce the `spendCalibration` object, download AHRQ’s HC-256 ASCII ZIP and run the following from the CommonDocs root. [Calibration script](engine/calibrate-meps.py) · [AHRQ HC-256 downloads](https://meps.ahrq.gov/data_stats/download_data_files_detail.jsp?cboPufNumber=HC-256)

```sh
python3 coverage-analysis/engine/calibrate-meps.py /path/to/h256dat.zip
```

For a group-level comparison of fixed employer funding and a reimbursement layer, use [CommonFunded analysis](../plan-structures/common-funded/analysis/README.md).
