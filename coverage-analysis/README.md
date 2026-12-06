# Coverage analysis

We built this tool to help people make a real financial decision about health coverage. It gives households a fair, realistic comparison of insurance, medical cost sharing, and direct payment. The aim is to help people choose an option they can afford that meets their care needs and leaves them with financial risk they can absorb.

Every model simplifies. We give each option the same synthetic bills and prices so people can see what the financing terms change. We publish the assumptions, show what changes in expensive years, and run [checks you can reproduce](analysis.test.mjs). The model has passed the checks we’ve run on it, including applying the same bills across options and showing when a payout cap shifts costs back to the household. Those checks establish how the model behaves under stated assumptions. A particular household’s future bills and payment outcomes remain uncertain.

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

**Where the bills come from.** CommonCare used published Kaiser and Agency for Healthcare Research and Quality (AHRQ) expenditure data to set the original spending targets. We use a compact generator for repeatable comparisons. The exact source editions and derivation of individual parameters are undocumented in this release. The age bands, risk and spend multipliers, event splits, and copay weights are published model inputs. The cited population studies show the concentration of realized spending across people. They provide context for the model’s shape and measure payments across payers, a different quantity from the bills subject to any one plan’s terms. [KFF expenditure analysis](https://www.healthsystemtracker.org/brief/how-health-spending-patterns-vary-by-demographics-in-the-u-s/) · [AHRQ expenditure concentration](https://meps.ahrq.gov/data_files/publications/st560/stat560.shtml) · [AHRQ expenditure definitions](https://meps.ahrq.gov/survey_comp/hc_technical_notes.shtml)

Shop model v3 uses 100 seeded, one-year draws at the supplied ages. It retains small positive bills and assigns no separate probability to a zero-claim year. We made that choice so more of the comparison shows what happens when people actually use care. It changes the spending distribution and can change rankings. Treat the output as a comparison under a stated spending profile. A household’s future spending and probability of needing no care remain unknown.

**Why cap the default sample.** We cap generated spending at **$200,000 per person-year** in the unscaled sample. We bound the default tail to keep uncalibrated extreme amounts from driving the routine comparison. Contract rates, cash prices, and negotiated settlements can be far below gross charges. Use the applicable allowed amount, a documented cash price, or an actual settlement when available. For an uncapped comparison, specify the paid or allowed amounts and how often they occur in the population under study. [Evidence on hospital prices and bargaining](AI-instructions.md#what-hospitals-bill-and-what-clears-payment) For larger liabilities, use an explicit household bill scenario or the pool stress test. At age 40, even removing the cap leaves a theoretical ceiling of $379,015 under the current age band and multipliers. Modeling million-dollar years requires an explicit severity and an assumed frequency. The scenario accepts amounts up to $2 million and assigns no odds to the outcome. The $200,000 sampling cap gives no protection against a larger real bill. [CMS hospital price transparency](https://www.cms.gov/newsroom/fact-sheets/hospital-price-transparency-enforcement-updates)

The [Shop projection](engine/project-costs.mjs) is a snapshot of `server/concepts/marketplace/shops/analysis/project-costs.mjs` from CommonCare 2.0 at `d08dff9bf03d057dde97d9e905519051e1979e2e`, with only its two import paths adapted. [Model settings](engine/model.json) carry the relevant fields from `server/lexicode/concepts/marketplace/shops/workflows/public-cost-model.json` at that revision. The [CommonFunded cost-sharing core](../plan-structures/common-funded/analysis/cost-sharing-core.mjs) matched the Shop's imported core byte for byte at the same revision. To update, compare those three sources, run the public tests, and recheck the sample and the public report against the upstream projections. The percentile, pricing-basis, and unranked explanations are public report additions.

For a group-level comparison of fixed employer funding and a reimbursement layer, use [CommonFunded analysis](../plan-structures/common-funded/analysis/README.md).
