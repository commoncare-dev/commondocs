import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyzeCoverage } from './analyze.mjs';

const exampleUrl = new URL('./example.json', import.meta.url);
const example = JSON.parse(readFileSync(exampleUrl, 'utf8'));

test('example preserves the Shop projections and exposes the payout cap in a larger bill scenario', () => {
  const report = analyzeCoverage(example);
  assert.equal(report.years, 500);
  assert.equal(report.averageUninsured, 6125.76);
  assert.equal(report.annualBills.filter(bill => bill === 0).length, 94);
  assert.equal(report.annualBills.length, report.years);
  assert.equal(report.bands.at(-1).upper, null);
  assert.equal(report.bands.reduce((total, { count }) => total + count, 0), report.years);

  const [insurance, sharing] = report.plans;
  assert.equal(insurance.average, 7994.98);
  assert.equal(sharing.average, 4880.29);
  assert.equal(sharing.p95AnnualCost, 7199.59);
  assert.equal(insurance.scenario, 14260);
  assert.equal(sharing.scenario, 77520);
  assert.equal(report.exclusionScenario.averageAnnualCost, 5855.01);

  const averageReport = analyzeCoverage({ ...example, scenario: undefined });
  assert.deepEqual(averageReport.plans.map(({ key }) => key), [sharing.key, insurance.key]);
  assert.deepEqual(averageReport.annualBills, report.annualBills);
  assert.deepEqual(analyzeCoverage({ ages: example.ages, options: [] }).annualBills, report.annualBills);
});

test('a changed seed is shared across options and the no-payment stress test', () => {
  const request = { ...example, seed: 0, useTaxCredits: true,
    exclusionScenario: { ...example.exclusionScenario, excludedPercent: 100 } };
  const report = analyzeCoverage(request);
  assert.deepEqual(report, analyzeCoverage(request));
  assert.notDeepEqual(report.annualBills, analyzeCoverage(example).annualBills);
  const [insurance, sharing] = report.plans;
  assert.equal(insurance.annualPremium, 3720);
  assert.equal(insurance.quotedMonthlyPremium, 480);
  assert.equal(insurance.pricingBasis, 'quoted-after-tax-credits');
  assert.equal(sharing.pricingBasis, 'gross');
  assert.equal(report.exclusionScenario.averageHouseholdPaid, report.averageUninsured);
  assert.equal(report.exclusionScenario.highestAnnualCost, Math.round((report.worstUninsured + sharing.annualPremium) * 100) / 100);
});

test('household terms and a fixed bill amount distinguish embedded and aggregate deductibles', () => {
  const insurance = example.options[0];
  const annual = { ...insurance, details: undefined,
    costSharing: { ...insurance.costSharing, coinsurance: 0, familyDeductible: 8000, familyMax: 14000 } };
  const aggregate = { ...annual, id: 'aggregate',
    costSharing: { ...annual.costSharing, individualDeductible: 3500, familyDeductible: 9000, familyDeductibleType: 'aggregate' } };
  const missingFamily = { ...insurance, id: 'incomplete' };
  const keys = ['healthsherpa:marketplace', 'healthsherpa:aggregate'];
  const report = analyzeCoverage({
    ages: [40, 9],
    options: [annual, aggregate, missingFamily],
    scenario: { bills: 10000, events: 1 },
    deductibleComparison: keys,
    exclusionScenario: { optionKey: 'healthsherpa:incomplete', excludedPercent: 15 },
  });
  assert.deepEqual(report.plans.map(({ scenario }) => scenario), [13760, 14760, undefined]);
  assert.equal(report.deductibleComparison.deductibleReduction, 500);
  assert.equal(report.plans.at(-1).unrankedReason, 'missing-family-terms');
  assert.equal(report.exclusionScenario, null);

  const oneLargeBill = analyzeCoverage({
    ages: [40, 9], options: [annual, aggregate],
  });
  const [embedded, other] = keys.map(key => oneLargeBill.plans.find(plan => plan.key === key));
  assert.ok(embedded.annualTotals.some((total, index) => total < other.annualTotals[index]));
});

test('bad inputs fail explicitly, and the local CLI accepts a file or stdin', () => {
  assert.throws(() => analyzeCoverage({ ...example, ages: [] }), /ages/);
  assert.throws(() => analyzeCoverage({ ...example, options: [...example.options, example.options[0]] }), /unique/);
  assert.throws(() => analyzeCoverage({ ...example, exclusionScenario: { optionKey: 'missing', excludedPercent: 30 } }), /optionKey/);
  const insurance = example.options[0];
  const invalid = { ...insurance, costSharing: { ...insurance.costSharing, coinsurance: 25 } };
  assert.throws(() => analyzeCoverage({ ...example, options: [invalid] }), /coinsurance/);
  const cli = fileURLToPath(new URL('./run-analysis.mjs', import.meta.url));
  const fromFile = spawnSync(process.execPath, [cli, fileURLToPath(exampleUrl)], { encoding: 'utf8' });
  const fromStdin = spawnSync(process.execPath, [cli, '-'], { input: JSON.stringify(example), encoding: 'utf8' });
  assert.equal(fromFile.status, 0, fromFile.stderr);
  assert.equal(fromStdin.status, 0, fromStdin.stderr);
  assert.deepEqual(JSON.parse(fromFile.stdout), analyzeCoverage(example));
  assert.equal(fromFile.stdout, fromStdin.stdout);
  const failed = spawnSync(process.execPath, [cli, '-'], { input: '{}', encoding: 'utf8' });
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout, '');
  assert.match(failed.stderr, /ages/);
});

test('million-dollar years can take pooled claims above gross premium at fixed enrollment', () => {
  const cli = fileURLToPath(new URL('./run-catastrophic-stress.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.poolPremium, 576_000_000);
  const [cap, , million] = report.cases;
  assert.equal(cap.outcomes.find(row => row.catastrophicMemberYears === 500).premiumsLessPlanPayments, 93_117_390);
  assert.equal(million.planPaymentPerCatastrophicYear, 991_500);
  assert.equal(million.minimumCasesWithClaimsAbovePremium, 190);
  assert.ok(million.outcomes.find(row => row.catastrophicMemberYears === 189).premiumsLessPlanPayments > 0);
  assert.ok(million.outcomes.find(row => row.catastrophicMemberYears === 190).premiumsLessPlanPayments < 0);
  assert.equal(million.outcomes.find(row => row.catastrophicMemberYears === 500).premiumsLessPlanPayments, -306_882_610);
});
