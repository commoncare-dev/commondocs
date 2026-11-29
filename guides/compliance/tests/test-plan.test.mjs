// SPDX-License-Identifier: CC0-1.0
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { evaluatePlan } from "./test-plan.mjs";

const sample = JSON.parse(await readFile(new URL("./sample-assessment.json", import.meta.url)));
const finding = (result, id) => result.findings.find(({ ruleId }) => ruleId === id);

test("sample demonstrates independent eligibility, utilization, and concentration results", () => {
  const result = evaluatePlan(sample);
  assert.equal(result.mode, "projection");
  assert.equal(result.status, "fail");
  assert.equal(finding(result, "section125.eligibility-ratio").status, "pass");
  const utilization = finding(result, "section125.contribution-and-benefit-utilization");
  assert.equal(utilization.status, "fail");
  assert.equal(utilization.metrics.highlyCompensatedUtilizationPercent, "6.00");
  assert.equal(utilization.metrics.otherUtilizationPercent, "4.00");
  const key = finding(result, "section125.key-concentration");
  assert.equal(key.status, "pass");
  assert.equal(key.metrics.groupPercent, "25.00");
});

test("thresholds reflect the eligibility census and its separate inclusion flags", () => {
  const input = structuredClone(sample);
  const cafeteria = input.cafeteria[0];
  cafeteria.census = Array.from({ length: 11 }, (_, i) => ({
    id: `employee-${i}`, includeInEligibility: i !== 10,
    highlyCompensatedIndividual: i < 2, benefiting: i < 4,
  }));
  const rule = "section125.eligibility-ratio";
  const borderline = finding(evaluatePlan(input), rule);
  assert.equal(borderline.metrics.safeHarborPercent, "35.00");
  assert.equal(borderline.metrics.unsafeHarborPercent, "25.00");
  assert.equal(borderline.metrics.ratioPercent, "25.00");
  assert.equal(borderline.status, "review_required");
  cafeteria.census[3].benefiting = false;
  assert.equal(finding(evaluatePlan(input), rule).status, "fail");
  cafeteria.census[3].benefiting = true;
  cafeteria.census[4].benefiting = true;
  assert.equal(finding(evaluatePlan(input), rule).status, "pass");
});

test("contribution comparison uses only the selected method and exact cents", () => {
  const input = structuredClone(sample);
  const cafeteria = input.cafeteria[0];
  cafeteria.utilizationBasis = "employer-contributions";
  for (const row of cafeteria.census) {
    row.employerContributionsUsedCents = row.highlyCompensatedParticipant ? 480000 : 240000;
  }
  const rule = "section125.contribution-and-benefit-utilization";
  assert.equal(finding(evaluatePlan(input), rule).status, "pass");
  cafeteria.census[0].employerContributionsUsedCents += 1;
  assert.equal(finding(evaluatePlan(input), rule).status, "fail");
  cafeteria.census[0].statutoryNontaxableBenefitsCents += 1;
  const key = finding(evaluatePlan(input), "section125.key-concentration");
  assert.equal(key.metrics.groupPercent, "25.00");
  assert.equal(key.status, "fail");
});

test("missing census fields and undefined ratios stay visible", () => {
  const input = structuredClone(sample);
  const cafeteria = input.cafeteria[0];
  cafeteria.census[0].includeInEligibility = null;
  cafeteria.census[0].statutoryNontaxableBenefitsCents = null;
  cafeteria.census[0].compensationCents = 0;
  input.acaOffer[0].fullTimeEmployees = null;
  const result = evaluatePlan(input);
  assert.equal(finding(result, "section125.eligibility-ratio").status, "missing_evidence");
  assert.equal(finding(result, "section125.key-concentration").status, "missing_evidence");
  assert.equal(finding(result, "section125.contribution-and-benefit-utilization").status, "review_required");
  assert.equal(finding(result, "section4980h.monthly-offer-threshold").status, "missing_evidence");
});

test("self-insured eligibility can pass the 70/80 route or use a reviewed classification", () => {
  const input = structuredClone(sample);
  const item = input.selfInsuredMedical[0];
  item.census = Array.from({ length: 10 }, (_, i) => ({
    id: `employee-${i}`, includeInEligibility: true, eligible: i < 7, benefiting: i < 6,
  }));
  const rule = "section105h.eligibility";
  const numerical = finding(evaluatePlan(input), rule);
  assert.deepEqual(numerical.metrics, { included: 10, eligible: 7, benefiting: 6, seventy: false, seventyEighty: true });
  assert.equal(numerical.status, "pass");
  item.census[5].benefiting = false;
  assert.equal(finding(evaluatePlan(input), rule).status, "review_required");
  item.classificationNondiscriminatory = true;
  assert.equal(finding(evaluatePlan(input), rule).status, "pass");
  item.classificationNondiscriminatory = false;
  assert.equal(finding(evaluatePlan(input), rule).status, "fail");
});

test("proposed DCAP average uses positive recipients and owner concentration uses its own pool", () => {
  const input = structuredClone(sample);
  const item = input.dependentCare[0];
  const average = "section129.average-benefits";
  const owner = "section129.owner-concentration";
  const result = evaluatePlan(input);
  assert.equal(finding(result, average).metrics.ratioPercent, "60.00");
  assert.equal(finding(result, owner).status, "fail");
  item.census[1].includeInAverage = false;
  item.census[2].assistanceCents = 220000;
  assert.equal(finding(evaluatePlan(input), average).status, "pass");
  assert.equal(finding(evaluatePlan(input), average).metrics.ratioPercent, "55.00");
  item.census[2].assistanceCents -= 1;
  assert.equal(finding(evaluatePlan(input), average).status, "fail");
  assert.equal(finding(evaluatePlan(input), owner).metrics.totalBenefitCents, "859999");
  delete item.averageMethod;
  assert.equal(finding(evaluatePlan(input), average).status, "review_required");
});

test("ACA offer-count arithmetic handles either threshold and rejects impossible counts", () => {
  const input = structuredClone(sample);
  const item = input.acaOffer[0];
  const rule = "section4980h.monthly-offer-threshold";
  let result = finding(evaluatePlan(input), rule);
  assert.equal(result.metrics.meetsFive, true);
  assert.equal(result.metrics.meets95, false);
  assert.equal(result.status, "pass");
  item.qualifyingOffers = 74;
  assert.equal(finding(evaluatePlan(input), rule).status, "fail");
  Object.assign(item, { fullTimeEmployees: 120, qualifyingOffers: 114 });
  result = finding(evaluatePlan(input), rule);
  assert.equal(result.metrics.meetsFive, false);
  assert.equal(result.metrics.meets95, true);
  assert.equal(result.status, "pass");
  item.qualifyingOffers = 121;
  assert.throws(() => evaluatePlan(input), /exceed the employee count/);
});

test("rejects duplicate employees, misspelled inputs, and prematurely labeled actual runs", () => {
  const input = structuredClone(sample);
  input.cafeteria[0].census.push(input.cafeteria[0].census[0]);
  assert.throws(() => evaluatePlan(input), /distinct employee IDs/);
  assert.throws(() => evaluatePlan({ ...sample, planYearEd: "2026-12-31" }), /Unknown field/);
  assert.throws(() => evaluatePlan({ ...sample, mode: "actual" }), /complete plan year/);
});
