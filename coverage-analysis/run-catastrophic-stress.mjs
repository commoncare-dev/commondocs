import { readFileSync } from 'node:fs';
import { analyzeCoverage } from './analyze.mjs';

const memberYears = 100_000;
const catastropheBills = [200_000, 500_000, 1_000_000];
const catastropheCounts = [0, 100, 250, 425, 500, 1_000];
const cents = dollars => Math.round(dollars * 100) / 100;

function stressTest(request, optionKey) {
  const base = analyzeCoverage({ ...request, useTaxCredits: false });
  if (base.ages.length !== 1) throw Error('Use one age to represent a pool of otherwise identical single-member exposures.');
  const insurance = base.plans.filter(plan => plan.option.type === 'aca' || plan.option.type === 'mm');
  const selected = optionKey ? insurance.find(plan => plan.key === optionKey) :
    insurance.length === 1 ? insurance[0] : undefined;
  if (!selected?.riskPool) throw Error('Supply one modeled insurance option or specify its source:id key.');
  const ordinaryInput = { ages: base.ages, seed: base.seed, options: [selected.option] };
  const premiumPerMember = selected.annualPremium;
  if (premiumPerMember <= 0) throw Error('The gross annual premium must round to at least one cent.');
  const poolPremium = cents(premiumPerMember * memberYears);
  if (!Number.isSafeInteger(Math.round(poolPremium * 100))) throw Error('Pool premium exceeds the supported dollar range.');
  const ordinaryPlanPayment = selected.riskPool.averagePlanPaid;
  const cases = catastropheBills.map(bills => {
    const [plan] = analyzeCoverage({ ...ordinaryInput, scenario: { bills, events: 1 } }).plans;
    const householdMedicalPayment = cents(plan.scenario - plan.annualPremium);
    const catastrophicPlanPayment = cents(bills - householdMedicalPayment);
    const incrementalPlanPayment = cents(catastrophicPlanPayment - ordinaryPlanPayment);

    const minimumCasesWithClaimsAbovePremium = (() => {
      if (ordinaryPlanPayment > premiumPerMember) return 0;
      if (incrementalPlanPayment <= 0) return null;
      // Calculate in integer cents so an exact tie does not count as exceeding premiums.
      const gapCents = Math.round(cents(poolPremium - ordinaryPlanPayment * memberYears) * 100);
      const incrementalCents = Math.round(incrementalPlanPayment * 100);
      const count = Math.floor(gapCents / incrementalCents) + 1;
      return count <= memberYears ? count : null;
    })();

    const counts = new Set(catastropheCounts);
    if (minimumCasesWithClaimsAbovePremium !== null && minimumCasesWithClaimsAbovePremium > 0) {
      counts.add(minimumCasesWithClaimsAbovePremium - 1);
      counts.add(minimumCasesWithClaimsAbovePremium);
    }
    return {
      allowedBillsPerCatastrophicYear: bills,
      householdMedicalPaymentPerCatastrophicYear: householdMedicalPayment,
      planPaymentPerCatastrophicYear: catastrophicPlanPayment,
      minimumCasesWithClaimsAbovePremium,
      outcomes: [...counts].sort((a, b) => a - b).map(count => {
        const planPayments = cents(ordinaryPlanPayment * (memberYears - count) + catastrophicPlanPayment * count);
        return {
          catastrophicMemberYears: count,
          planPayments,
          premiumsLessPlanPayments: cents(poolPremium - planPayments),
          claimsPerPremiumDollar: planPayments / poolPremium,
        };
      }),
    };
  });

  return {
    optionKey: selected.key, modelVersion: base.modelVersion, seed: base.seed, age: base.ages[0],
    ordinarySampleYears: base.years, memberYears, premiumPerMember, poolPremium, ordinaryPlanPayment, cases,
  };
}

try {
  const [input = new URL('./example.json', import.meta.url), optionKey, ...extra] = process.argv.slice(2);
  if (extra.length) throw Error('Usage: node run-catastrophic-stress.mjs [input.json] [source:id]');
  const request = JSON.parse(readFileSync(input === '-' ? 0 : input, 'utf8'));
  console.log(JSON.stringify(stressTest(request, optionKey), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
