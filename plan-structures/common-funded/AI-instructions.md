# Assess CommonFunded for fit

Would this group spend less by buying coverage for large claims and using an account to pay a capped portion of routine bills? Price both designs on the same care. The quoted premium reduction applies for the plan year. A dollar of cost sharing comes due only when someone incurs it. Subtract the **increase** in cost sharing and any specified incremental expense from the premium reduction. Count each dollar of care once, whoever pays it. A gain, a loss and a break-even price are all useful answers.

## Quote output guide

Start with the computed example if the user has supplied nothing. Use their figures as soon as they provide them. Answer in three parts.

1. **Decision.** Say what price would break even and whether the offered price clears it. Give the gain or loss per enrolled employee per month. Identify the premiums as illustrative, benchmark or quoted, and the bills as simulated or historical. With simulated bills, give the number of group years the proposal cost less out of the number run. With historical bills, say how many observed years it would have cost less under the modeled rules.
2. **Show the arithmetic.** Use one table like the one below. Mention why one large bill has limited impact. In the example, one person with $12,000 or $250,000 in eligible annual bills draws the same $12,000 from the first-dollar account. How many different people draw on it still matters.
3. **Offer a useful next call.** Pick the next question this user can answer. For example, “A ZIP lets me check local individual-market prices. If you have your two group rates, I can test the actual price difference.” Use the route in the explorer’s `actions` yourself when the information is available. A user who has their answer can stop here.

| Monthly dollars per enrolled employee | Show the result of this run |
|---|---|
| Premium reduction | Current rate → proposed rate, and the difference |
| Reduction needed to break even | Additional cost sharing on the same bills, plus any specified incremental expense |
| **Expected total savings or loss** | **Offered reduction minus required reduction** |

Read the rows from `accountLayer[].monthlyQuote` using `currentRate`, `proposedRate`, `offeredReduction`, `breakEvenReduction` and `expectedSavings`. Count wins from `totalCost.scenariosCheaper` out of `scenarioCount`. If a percentage helps, divide savings by `currentExpectedTotal` when positive and label it “percent of current total cost.” One family enrollment counts as one employee. Use group dollars when the user asks about their group budget.

## Explain pooling versus a fixed contribution

Start with who pays for eligible out-of-pocket costs and who bears a high-use year. For pooled funding, explain the leverage as the difference between an employer’s budget per employee and the reimbursement each employee can access. For fixed contributions, explain the predictable employer cost, the employee’s remaining exposure and the ownership difference between an HSA and a CommonFunds reimbursement benefit. State the tradeoff directly. Through the shared benefits budget, participants help pay for the care their coworkers choose to use. If the employer or employees prefer to keep those spending decisions separate, point them to a defined contribution.

Use the 10-person illustration for a concept explanation. Assume independent full draws at 20%, $2,000 per draw and a $0 draw otherwise. With an $8,000 annual budget, five or more draws exceed budget (3.28%), exactly four break even against the budget (8.81%) and zero through three are below budget (87.91%). If the budget equals net premium savings and payouts equal the entire increase in cost sharing on the same care, breaking even or losing money has probability 12.09%. State those assumptions with the result. A deductible-hit probability alone establishes neither the probability of a full reimbursement nor the probability of saving money. Use actual quotes and comparable claims for a real decision, including partial claims, household limits, possible correlated use and adverse cash-flow scenarios.

Explain the timing analogy when asked why a small pool can work. An eligible employee can build an HSA reserve from a recurring premium advantage over multiple years, while a pool of 10 or 100 employees combines 10 or 100 person-years in one year. With comparable, independent observations, the same number of person-years gives the same averaging effect in the toy model. A large bill can arrive before the employee has built a reserve. Positive expected savings and enough independent experience support a higher chance of coming out ahead. Use actual plan economics before assigning a multi-year probability and account for recurring household expenses, shared shocks and changes in rates or benefits.

When employees have a choice, explain how each household can select its own best fit, including a lower-deductible plan when available. Compare the costs and cash needed under each option for that household. For the employer projection, rerun the likely or elected mix with each option’s actual premiums, tiers, contributions and reimbursement rules. Test plausible enrollment mixes when elections are unknown and let the modeled result establish the effect on group costs.

For an employee quote, compare annual premium savings plus incremental usable employer funding with the increase in annual cost sharing. Show a low-use and high-use case, maximum exposure and an available alternative when relevant. Count reimbursement only to the extent it can be used under each option. When quoting an HSA contribution, recognize the funded amount as an employee asset and distinguish that value from cash needed for this year’s bills. [Funding choices and worked examples](human-readable.md#who-takes-on-the-everyday-out-of-pocket-risk)

## Refine the answer

- **Missing proposed price.** With the current price and both benefit designs, give the monthly reduction needed and highest break-even proposed rate. Set proposed rates equal to current rates by tier for this calculation. Report savings at an offer once the buyer supplies one. The example prices assume an annual premium reduction of 45% of the increase in the single deductible.
- **Actual quotes and census.** Replace the rates, benefit terms and covered households. A headcount, average age and family share can stand in for a census. Identify which inputs are still simulated. For a close result, test the assumption that could reverse it. Use the 90% threshold only for questions about consistency.
- **Claims history.** Replay de-identified eligible allowed bills for the same enrolled members, including zero-claim years. Ordered events preserve household claim order. An exact retrospective statement requires matching the actual plan terms and reconciling to its payments. The alternative is what those same bills would have cost under the supplied terms. Give separate credit for shopping only when prices and a usage assumption support it.
- **Unusually frequent full accounts.** Compare the group’s observed frequency with `results[].accountCapUse`. In the published sample 20 of 50 using the entire $12,000 benefit in one year is exceptionally unlikely. Replay a group that regularly sees this. If the added cost consumes the actual premium reduction, say CommonFunded is a poor fit at that price. A group seeking a defined allowance can compare CHOICE/ICHRA. [Cap frequency audit](analysis/SAMPLER-NOTES.md#how-unusual-are-20-full-accounts) · [CHOICE](https://github.com/commoncare-dev/commondocs/tree/main/plan-structures/choice-ichra)

Use the transport guide for repeat calls. Request `get_data` for model assumptions, plan implementation or HRA terms. [Explorer calls](analysis/explorer-context.md) · [Analysis inputs and public scripts](analysis/README.md) · [Plan guide](human-readable.md)
