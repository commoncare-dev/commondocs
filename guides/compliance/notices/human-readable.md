---
id: guide.group-health-plan-notices
title: Group Health Plan Notices
kind: compliance-guide
status: reference
version: "1.1"
reviewed: "2026-11-29"
---

# Group health plan notices

Version 1.1 · Reviewed November 29, 2026 · U.S. federal framework

Start with the plan's adopted benefits and a roster that includes anyone who may need a notice. Employee payroll records, enrollment records, dependents, retirees, and COBRA records can each hold part of that roster. Use a stable ID to join them and retain the facts used for each notice decision. [CommonDocs Appendix C](../../../plan-docs/appendix-c-allowances.md)

## Notices the generator evaluates

| Notice ID | Recipient and trigger | Timing |
| --- | --- | --- |
| `employer-chip` | Employees residing in a state listed in the DOL premium-assistance model when the employer's plan provides medical care in one or more participating states. Include employees who waived coverage and employees who are ineligible for it. | Annually. The administrator supplies the distribution date. [DOL guidance](https://www.govinfo.gov/content/pkg/FR-2010-02-04/html/2010-2409.htm) |
| `medicare-part-d-creditable` and `medicare-part-d-noncreditable` | Part D–eligible people enrolled in or seeking to enroll in the prescription drug option. Include eligible dependents, COBRA beneficiaries, and retirees where applicable. Determine creditable status for each drug option and coverage period. | Before October 15 annually, before the individual's initial Part D enrollment period, before their drug coverage begins, when creditable status changes, and on request. [42 CFR § 423.56](https://www.ecfr.gov/current/title-42/section-423.56) · [CMS guidance](https://www.cms.gov/medicare/employers-plan-sponsors/creditable-coverage) |
| `whcra-annual` and `whcra-enrollment` | Participants in plans subject to the Women's Health and Cancer Rights Act. These notices explain mastectomy-related benefits. | At enrollment and annually. The administrator supplies the annual distribution date. [DOL reporting and disclosure guide](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/reporting-and-disclosure-guide-for-employee-benefit-plans) |
| `hipaa-special-enrollment` | Employees eligible to enroll in the group health plan. The model includes Medicaid and CHIP special enrollment rights. | At or before the employee's first opportunity to enroll. [29 CFR § 2590.701-6](https://www.ecfr.gov/current/title-29/section-2590.701-6) · [DOL CHIPRA guidance](https://webapps.dol.gov/elaws/ebsa/health/employer/1C19.asp) |
| `marketplace-offer`, `marketplace-no-offer` | All new employees of an FLSA-covered employer, including employees who are ineligible for employer coverage. | At hire. [DOL coverage options guidance](https://www.dol.gov/agencies/ebsa/employers-and-advisers/guidance/technical-releases/13-02) |
| `cobra-general`, `cobra-election`, `cobra-unavailability`, `cobra-early-termination` | Covered employees and spouses for general notice. Applicable qualified beneficiaries and individuals for the remaining notices. | General notice generally within 90 days or by an earlier election deadline. Election and unavailability generally within 14 days of the administrator receiving notice. For applicable employer-reported events where the employer administers the plan, use the 44-day rule. Give early termination notice as soon as practicable after determining that coverage will end. [General notice rule](https://www.ecfr.gov/current/title-29/section-2590.606-1) · [Administrator notice rules](https://www.ecfr.gov/current/title-29/section-2590.606-4) |
| `sbc`, `sbc-material-change` | Eligible participants and beneficiaries at application or request. At renewal automatically furnish the enrolled or auto-reenrolled benefit package. Use the completed SBC for each applicable package. | With application or renewal materials, 30 days in advance for automatic renewal subject to the carrier exception, within 90 days of special enrollment, and as soon as practicable within seven business days of a request. A midyear material change affecting the SBC generally requires 60 days' advance notice. [SBC timing and recipients](https://www.ecfr.gov/current/title-29/section-2590.715-2715) |

The [models](models/) are Markdown templates with stable IDs, source references, and the repository's [interpolation syntax](../../../scripts/README.md#generate-plan-documents-and-an-spd). The source directory includes the original [COBRA general](models/source/dol-cobra-general.docx) and [election](models/source/dol-cobra-election.docx) notices, Marketplace notices for employers [with an offer](models/source/dol-marketplace-offer.pdf) and [without an offer](models/source/dol-marketplace-no-offer.pdf), the [SBC standard form](models/source/cms-sbc-template.pdf), and the original English models for [Employer CHIP](models/source/dol-employer-chip-2026-07-31.pdf), [Medicare Part D creditable](models/source/cms-10182-cc.pdf), and [Medicare Part D non-creditable](models/source/cms-10182-nc.pdf). The Markdown versions adapt agency models or regulatory content for the plan’s terms. Use the completed standard form approved for the benefit package when furnishing an SBC. The engine references that document in the manifest. The CHIP model includes the national directory of 39 states. For translated source forms, see the agencies' publishing pages. [DOL CHIPRA forms](https://www.dol.gov/agencies/ebsa/laws-and-regulations/laws/chipra) · [CMS model letters](https://www.cms.gov/medicare/employers-plan-sponsors/creditable-coverage/model-notice-letters)

## Run the generator

Use Node.js 22 or later. From the repository root:

```sh
node guides/compliance/notices/notice-engine.mjs screen guides/compliance/notices/sample-population.json
node guides/compliance/notices/notice-engine.mjs screen guides/compliance/notices/sample-population.json --render
node guides/compliance/notices/notice-engine.mjs screen guides/compliance/notices/sample-administration.json --render
```

`screen` writes a JSON manifest to standard output with one row per person. Each row contains `notices` supported by the supplied facts and `review` entries for unresolved applicability. A notice has `pending`, `manual`, or `delivered` status. Manual means the obligation applies and the administrator needs a completed document, authoritative deadline, or further action. Notices include an obligation ID, trigger, reason, and any registered model path and deadline. The manifest lists selected annual cycles and proposed delivery groups. Add `--render` to include filled Markdown on each notice. Blank or missing template fields move the notice to manual, remove it from proposed deliveries, and produce a `renderError` and a nonzero exit status with the manifest available for inspection.

To render a single notice, pass its ID or a registered model path and a JSON object containing the model's interpolation values:

```sh
node guides/compliance/notices/notice-engine.mjs render models/employer-chip.md guides/compliance/notices/sample-population.json
node guides/compliance/notices/notice-engine.mjs render whcra-annual guides/compliance/notices/sample-population.json
```

JavaScript integrations can import `generateNoticePlan(input)`, `renderNoticePlan(input)`, `resolveNotice(idOrPath)`, and `renderNotice(idOrPath, values)` from [notice-engine.mjs](notice-engine.mjs). The engine runs locally and produces content for delivery. Keep the generated manifest and actual delivery history in the plan's own records.

## Prepare the population and plan facts

Use the [synthetic population](sample-population.json) as a complete example. Each run requires an `asOf` date and a `people` array. Use ISO dates and keep ZIP codes as strings, including leading zeroes. Choose annual notices through `annual.chipDate`, `annual.medicareYear`, and `annual.whcraDate`. Omit an annual field to skip that cycle. The engine rejects unknown control fields so a misspelling cannot silently skip a notice. Set `documentDate` to the date that belongs on rendered notices. It defaults to `asOf`. For an annual Part D notice, set `annual.medicareCoverageOn` to the date the coverage being described applies, such as the upcoming renewal date if the notice describes renewed coverage. It defaults to October 14 of the chosen year.

| Supply | How the engine uses it |
| --- | --- |
| `people[].id`, `age`, `zip`, and `state` | `id` is required and unique. Age is optional and informs Medicare follow-up. An explicit residence `state` overrides ZIP inference. The offline lookup uses the first five ZIP digits. It reports an uncertain ZIP if the Census match spans states or is missing. |
| `people[].role` and `participant` | Roles are `employee`, `spouse`, `dependent`, `retiree`, `cobra`, and `other`. Use `employee` for someone currently employed even if that employee waived coverage. Set `participant` to true for a participant to whom the annual WHCRA notice applies, or false when confirmed outside that audience. |
| `people[].partDEligible` and `drugOptionIds` | Use confirmed Part D eligibility and list each covered option the person is enrolled in or seeking. `false` records confirmed ineligibility. An empty option array confirms there is no applicable drug option. Omit a field when the fact is unknown. Supply `partDEligibleOn` for a known future eligibility date. A confirmed initial enrollment event can establish eligibility for its advance notice. Other Part D events can supply `partDEligible` as of the event. People under 65 can be eligible. Age alone leaves eligibility open. [Medicare eligibility](https://www.medicare.gov/basics/get-started-with-medicare/before-65) · [Part D eligibility](https://www.ecfr.gov/current/title-42/section-423.30) |
| `plan.medicalCareStates` | States in which the plan provides medical care to residents, including through an insurer, provider arrangement, or reimbursement. The CHIP rule checks whether this plan footprint intersects the DOL list and then evaluates each employee's home state. [DOL guidance](https://www.govinfo.gov/content/pkg/FR-2010-02-04/html/2010-2409.htm) |
| `plan.drugOptions` | Supply a unique `id`, `name`, and `status` for each drug option. Status is `creditable`, `non-creditable`, or `unknown`. Use distinct IDs when determinations differ by coverage period. Set `effectiveOn` (inclusive) and `endsOn` (exclusive) when known. Each event identifies the applicable option IDs. An empty array confirms the plan has no relevant drug options. Use the carrier, PBM, or actuarial determination for the applicable period. For 2027, the revised simplified methodology for qualifying non–Retiree Drug Subsidy plans includes a 73% threshold, reasonable covered drug categories, and reasonable retail pharmacy access. [CMS 2027 final rule](https://www.govinfo.gov/content/pkg/FR-2026-04-06/html/2026-06600.htm) |
| `plan.whcraApplies` and `plan.hipaaSpecialEnrollmentApplies` | Set each to true or false based on the plan design. Omit unknown values for review. |
| Rendering values | Supply `plan.sponsorName`, `plan.contact` with `name`, `phone`, and `address`, and the selected drug option's `enrollmentImpact` and `reinstatement` as complete prose. For WHCRA enrollment, supply `plan.whcraCostSharing`. For the special enrollment notice, supply `plan.specialEnrollmentDays` (at least 30) and `plan.medicaidChipEnrollmentDays` (at least 60). Standalone Part D rendering uses `notice.date`, `notice.coverageOn`, and a `drugOption.status` that matches the variant in the interpolation object. The CHIP model is ready to render with an empty object. |

An age-and-ZIP census can begin screening. Add employment roles, Part D eligibility, option elections or applications, and plan facts to produce a distribution list. A Census match can flag a potential recipient. Confirm residence before excluding an employee based on ZIP. Set `plan.chipDistribution` to `all-employees` to use the national notice for every known employee. [DOL CHIP distribution guidance](https://www.govinfo.gov/content/pkg/FR-2010-02-04/html/2010-2409.htm) The [Census ZCTA-to-county relationship file](https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt) is the source for [the ZIP lookup](data/zcta-states.json). Each state lists the five-digit ZCTAs that overlap one of its counties by positive land area. ZCTAs approximate ZIP geography and some postal ZIPs have no ZCTA. [Census ZCTA limitations](https://www.census.gov/programs-surveys/geography/guidance/geo-areas/zctas.html)

The [CHIP state snapshot](data/chip-programs.json) is current as of July 31, 2026, the date stated in the source model. Check DOL for the current model each cycle and record the check as `annual.chipSourcesVerifiedOn`. The generator accepts a check performed on or after the model date, by the run and distribution dates, and within the preceding annual distribution cycle (up to 366 days). When DOL revises the directory, update the model, source PDF, and state snapshot together. For a prior cycle, use the directory in effect at that time. [DOL CHIP model notices](https://www.dol.gov/agencies/ebsa/laws-and-regulations/laws/chipra)

### Enrollment and coverage events

Add `events` to a person with a `type` and `date` for each applicable event. Part D events can supply their own `drugOptionIds` to override the person's roster values.

| Event type | Date to supply |
| --- | --- |
| `first-enrollment-offer` | First date the employee has an opportunity to enroll |
| `health-enrollment` | Enrollment date for a participant in WHCRA coverage |
| `part-d-initial-enrollment` | First day of the individual's initial Part D enrollment period |
| `drug-enrollment` | Effective date of the employer prescription drug coverage |
| `drug-status-change` | Date the option's creditable status changes. Set `previousCoverageCreditable` to true if the option is losing creditable status to include that language in the non-creditable notice. |
| `drug-coverage-end` | Date the plan stops offering drug coverage. Produces a required manual item for a confirmed eligible person. |
| `part-d-request` | Date the person requests a copy. The manifest uses the request date for follow-up. Use `coverageOn` for a request about earlier coverage. |

### Hire, COBRA, and SBC events

COBRA notice deadlines start from enrollment and case events. Keep the event models available here for systems that calculate notice obligations. In CommonCare, use the plan’s enrollment termination flow to end active coverage and then use **COBRA Events** to administer continuation. See the [employee offboarding checklist](#employee-offboarding-and-cobra).

See [the administration example](sample-administration.json) for sample events, plan fields, and fully rendered Marketplace and COBRA notices. Each event should describe a known recipient or explicitly supplied triggering fact. Use distinct event IDs when multiple events of the same type occur on the same day.

| Event type | Date and inputs |
| --- | --- |
| `hire` | Hire date. Set `plan.marketplaceNoticeApplies` and `plan.marketplace.offersHealthPlan`. Include employer and offer details in `plan.marketplace`. |
| `cobra-coverage-start` | Coverage start for a covered employee or spouse. Supply `plan.cobraSubjectOn` if the plan becomes subject later and `electionDueOn` if an earlier election deadline applies to that household. The engine also checks the person's own supplied election events. Set `plan.cobraApplies` for these COBRA events. |
| `cobra-election`, `cobra-unavailability` | Administrator's receipt date. Set `employerReported` and `plan.cobraEmployerIsAdministrator` as applicable. For applicable employer-reported events with the employer as administrator, supply `plan.cobraStartsAtCoverageLoss` and the relevant `coverageLossOn` or `qualifyingEventOn`. The sample shows the election terms required for rendering. Unavailability uses `details.reason`. |
| `cobra-early-termination` | Administrator's determination date. Supply `terminationOn`, `details.reason`, and `details.alternativeCoverageRights`. The manifest calls for action as soon as practicable. |
| `sbc-application`, `sbc-renewal-application`, `sbc-coverage-change` | Application materials distribution or first eligibility date, renewal materials distribution date, or first day of coverage if SBC content changed since the application. |
| `sbc-renewal-automatic` | First day of the new plan year. For the insured-plan exception, use `carrierRenewalPending` with `carrierIssuedOn`, `carrierConfirmedOn`, or both as information arrives. |
| `sbc-special-enrollment`, `sbc-request`, `sbc-material-change` | Special enrollment date, request receipt date, or effective date of an applicable midyear material change. |

For an SBC event, set `plan.sbcApplies` and supply `benefitOptionIds` for the relevant packages. Use distinct option IDs for different benefit versions. An approved `sbcRef` or `changeNoticeRef` in `plan.benefitOptions` points to the actual document to furnish. Supply `businessClosedDates` with additional closed dates used to compute seven-business-day deadlines. Pass an empty array if only Saturdays and Sundays are excluded. Without a confirmed calendar the obligation remains manual.

## Deliver and track notices

Use a stable `plan.id` with `deliveryHistory`. For each obligation actually covered by a delivery, record its `obligationId`, `deliveredOn`, and an `evidenceRef` for the exact version sent and the delivery record. Reuse the evidence reference on each obligation that a single delivery satisfied. An annual Part D notice and a status-change notice may have different content despite sharing a model. Confirm which obligations the delivery satisfies. A late delivery remains visible with `delivery.onTime: false` when the rule has a computed deadline.

Set `householdId` for confirmed employee, spouse, and dependent relationships and `deliveryAddressId` for the verified common delivery address. The engine proposes joint deliveries for matching Part D notices within the same household at the same confirmed address. The manifest still includes a separate obligation for each person. Verify joint delivery and actual recipients, then record evidence for each obligation. Leave either field unset for individual delivery.

You can deliver the CHIP notice with enrollment materials if all employees entitled to it receive the notice as a separate, prominent item. For a Part D notice bundled with other materials, CMS calls for a prominent first-page reference in at least 14-point type. Send a separate Part D notice to a Medicare-eligible spouse or dependent known to live at a different address. Follow the applicable electronic delivery rules. [DOL CHIP distribution rules](https://www.govinfo.gov/content/pkg/FR-2010-02-04/html/2010-2409.htm) · [CMS Part D distribution guidance](https://www.cms.gov/CreditableCoverage/Downloads/Updated_Guidance_09_18_09.pdf)

The Part D disclosure to CMS is a separate online filing, generally due within 60 days of the start of the plan year and within 30 days of a change in creditable status or termination of drug coverage. Review applicability and exceptions, including the Retiree Drug Subsidy and the account-based medical plan exclusion under the 2027 final rule, before entering drug options. [CMS filing instructions](https://www.cms.gov/medicare/employers-plan-sponsors/creditable-coverage/disclosure-guidance-instructions) · [CMS 2027 final rule](https://www.govinfo.gov/content/pkg/FR-2026-04-06/html/2026-06600.htm)

## Employee offboarding and COBRA

Employee offboarding ends active participation and employer funding for the affected benefits. The COBRA case starts from the loss of eligible coverage and follows each qualified beneficiary through notice, election, payment, and closure. Give the case an owner and a next action. Divorce, dependent loss of eligibility, reduction in hours, and other qualifying events may enter the case workflow on their own. [DOL employer guide](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/an-employers-guide-to-group-health-continuation-coverage-under-cobra)

### End active coverage and verify the handoff

- [ ] **Confirm the event and dates.** Record the event date, last day of active coverage for each benefit and affected person, and the administrator’s receipt date when applicable. Check the plan’s terms and carrier or administrator records. Use **Terminate Enrollments** in CommonCare for a real loss of coverage. Route a proposed retroactive correction through the plan’s correction process before changing coverage. [Rescission rule](https://www.ecfr.gov/current/title-45/section-147.128)
- [ ] **Verify the employee and dependents.** Capture active elections and affected dependents as of the loss. Confirm personal contact details and last known mailing addresses, including dependents at a different address. Preserve the effective dates and coverage history.
- [ ] **Reconcile financial and eligibility changes.** Confirm what will happen to group membership, compensation, payroll deductions, employer contributions, recurring premiums and reimbursements, budgets, and payment-card limits if applicable. Verify the downstream carrier or administrator updates. Review pending claims and reimbursements by date incurred, applicable run-out rules, and continuation status. Keep access to prior claims, records, and appeal information available as applicable.
- [ ] **Review the COBRA case.** Open **COBRA Events** after termination. Verify the case exists and the triggering event, benefit options, and qualified beneficiaries are correct. Confirm federal COBRA or applicable state continuation, including the responsible employer, plan administrator, or carrier. Share the coverage loss date and applicable continuation or other coverage options with the affected people. [DOL COBRA guide](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/an-employers-guide-to-group-health-continuation-coverage-under-cobra) · [DOL special enrollment guidance](https://www.dol.gov/node/25144)

### Manage the case through closure

- [ ] **Furnish and track the appropriate notice.** Record the date it is due, the date and method it was furnished, the recipients, and the exact version sent. Follow up on returned mail, failed electronic delivery, or missing addresses. Issue an unavailability notice when required if the administrator receives the applicable event or disability notice and denies continuation. [29 CFR § 2590.606-4](https://www.ecfr.gov/current/title-29/section-2590.606-4)
- [ ] **Track elections by beneficiary.** Provide at least 60 days from the later of coverage loss or furnishing the election notice. Reconcile the deadline shown in CommonCare against those dates, including when beneficiaries are furnished notice on different dates. Record elections, waivers, and timely changes, and relay elected coverage and effective dates to the carrier or administrator. Coordinate claims for any period restored by election and timely payment. [DOL COBRA election guidance](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/an-employers-guide-to-group-health-continuation-coverage-under-cobra)
- [ ] **Track premiums and coverage changes.** Record any subsidy, first-payment deadline, subsequent premiums, grace periods, and receipts. Allow at least 45 days after election for the first payment and at least 30 days of grace for subsequent payments. Review second qualifying events and disability determinations for possible extensions. Keep eligibility and billing in sync with the continuation record. [DOL COBRA payment and extension guidance](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/an-employers-guide-to-group-health-continuation-coverage-under-cobra)
- [ ] **Close the case and retain evidence.** Record why and when continuation ended or why the election period closed without coverage. For early termination, furnish the required notice as soon as practicable after the determination. Reconcile the final coverage, charges, and claims with the carrier or administrator. Retain the event, notices, elections, payments, delivery evidence, and closure record. [29 CFR § 2590.606-4](https://www.ecfr.gov/current/title-29/section-2590.606-4)

## Other group health plan notices

These workflows require facts or documents outside the roster engine. Use the sponsoring employer's and administrator's applicable plan procedures.

| Notice or disclosure | Facts that drive it |
| --- | --- |
| SPD, SMM, and SAR | Enrollment, plan amendments, and annual reporting obligations. Address applicable Newborns’ Act language in the SPD. [DOL disclosure guide](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/reporting-and-disclosure-guide-for-employee-benefit-plans) |
| HIPAA Notice of Privacy Practices | Plan funding, information the plan receives, enrollment, periodic reminders, and material revisions. [HHS health-plan model](https://www.hhs.gov/hipaa/for-professionals/privacy/guidance/model-notices-privacy-practices/index.html) |
| ICHRA notice | The HRA offer, eligibility class, first eligibility date, and plan year. [DOL ICHRA model](https://www.dol.gov/agencies/ebsa/laws-and-regulations/rules-and-regulations/completed-rulemaking/1210-ab87/individual-coverage-model-notice) |
| No Surprises Act and claims notices | Plan website, applicable explanations of benefits, and claim or appeal events. [CMS surprise billing models](https://www.cms.gov/initiatives/no-surprise-billing/overview/notices) · [DOL claims notice models](https://www.dol.gov/agencies/ebsa/employers-and-advisers/plan-administration-and-compliance/health-plans) |
| Wellness and grandfathered-plan disclosures | Health-contingent rewards, the terms in wellness materials, or grandfathered status. [DOL model notices](https://www.dol.gov/agencies/ebsa/employers-and-advisers/plan-administration-and-compliance/health-plans) |
| State continuation and insured-plan notices | Funding arrangement and the relevant state's rules. Check these alongside federal COBRA, particularly for smaller employers. [DOL COBRA guide](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/an-employers-guide-to-group-health-continuation-coverage-under-cobra) |
| Permitted coverage rescission | Give each affected participant at least 30 days' written notice before a permitted retroactive rescission. Confirm grounds and the applicable exceptions. [Rescission rule](https://www.ecfr.gov/current/title-45/section-147.128) |
| Continuity of care | When a covered provider or facility relationship ends in a qualifying way, timely notify affected continuing-care patients and explain their right to elect transitional care. [Continuity-of-care statute](https://www.govinfo.gov/content/pkg/USCODE-2024-title29/pdf/USCODE-2024-title29-chap18-subchapI-subtitleB-part7-subpartB-sec1185h.pdf) |
| National Medical Support Notice and qualified medical child support orders | Route an incoming order to the plan administrator. Notify affected persons and complete the state response as applicable. For a National Medical Support Notice, the administrator generally returns Part B within 40 business days after the date of the notice. [DOL medical child support guide](https://www.dol.gov/sites/dolgov/files/ebsa/about-ebsa/our-activities/resource-center/publications/qualified-medical-child-support-orders.pdf) |
| CHIP coverage coordination | When a state Medicaid or CHIP program requests benefit information, the plan administrator supplies eligibility, benefit, premium, and cost-sharing details. The agency model calls for return within 30 days from its stated date. [CMS model disclosure form](https://www.cms.gov/Regulations-and-Guidance/Guidance/FACA/Downloads/MODELFORM.pdf) |
| Primary care provider designation | Where applicable, address the right to choose a primary care provider or pediatrician and access participating obstetrical or gynecological care without authorization. Include the notice when the plan provides an SPD or similar description of benefits. [DOL disclosure guide](https://www.dol.gov/agencies/ebsa/about-ebsa/our-activities/resource-center/publications/reporting-and-disclosure-guide-for-employee-benefit-plans) |
| Mental health parity disclosure | Obtain the plan’s mental health and substance use disorder medical-necessity criteria and make them available to eligible requesters. Provide explanations for denials as required. [DOL disclosure rights guide](https://www.dol.gov/agencies/ebsa/laws-and-regulations/laws/mental-health-parity/disclosure-guide-making-the-most-of-your-mental-health-and-substance-use-disorder-benefits) |
| Form 1095-C alternative furnishing | If the employer elects website notice and on-request furnishing, use the IRS instructions for the applicable reporting year to set posting, retention, and copy-request dates. Apply the relevant Form 1095-B rules where applicable. [IRS Form 1095-C instructions](https://www.irs.gov/instructions/i109495c) · [IRS Form 1095-B instructions](https://www.irs.gov/instructions/i109495b) |

CommonDocs notice-engine software is dedicated under [CC0 1.0](../../../LICENSE). Source model forms are identified by their issuing agencies.
