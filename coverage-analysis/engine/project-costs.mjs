import model from './model.json' with { type: 'json' };
import { adjudicateHousehold } from '../../plan-structures/common-funded/analysis/cost-sharing-core.mjs';

const sum = numbers => numbers.reduce((total, number) => total + number, 0);
const cents = dollars => Math.round(dollars * 100) / 100;
const ageBands = Object.entries(model.spendCalibration.amountsByAge).map(([age, amounts]) => [Number(age), amounts]);
const fixedMedicalCopay = /^\$((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s+copay(?:ment)?(?:\s*\/\s*visit)?(?:\s*(after deductible|;\s*deductible does not apply))?\.?$/i;
const planOrder = (a, b) => a.option.name.localeCompare(b.option.name) || a.key.localeCompare(b.key);
export const shopOptionKey = option => `${option.source}:${option.id}`;
export const shopOptionType = option => option.type ?? (option.source === 'healthsherpa' ? 'aca' : undefined);

export function quotedPremiumTaxCredit(gross, adjusted, months = 1) {
  return Number.isFinite(gross) && Number.isFinite(adjusted) && adjusted >= 0
    ? cents(Math.max(0, gross - adjusted) / months) : 0;
}

export function shopOptionsWithTaxCredits(options, includeCredits) {
  return includeCredits ? options.map(option => option.monthlyPremiumWithTaxCredits === undefined ? option :
    { ...option, monthlyPremium: option.monthlyPremiumWithTaxCredits }) : options;
}

export function filterShopOptions(options, filters) {
  return options.filter(option => {
    const type = shopOptionType(option);
    if (type && !filters.types.includes(type)) return false;
    if (option.source !== 'healthsherpa' || filters.watched.includes(shopOptionKey(option))) return true;
    return ['carrier', 'metal', 'network'].every(field =>
      !filters[field].length || filters[field].includes(option[field]));
  });
}

function simulateYears(ages, initialSeed = model.seed, targetAnnualBills) {
  let seed = initialSeed;
  const { multiplier, increment, modulus } = model.sampling;
  const random = () => {
    seed = (seed * multiplier + increment) % modulus;
    return seed / modulus;
  };
  const memberSamples = ages.map(age => {
    const [, amounts] = ageBands.find(([limit]) => age <= limit) ?? ageBands.at(-1);
    const shuffled = [...amounts];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1));
      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }
    return shuffled;
  });
  const years = Array.from({ length: model.years }, (_, index) => {
    const bills = memberSamples.map(amounts => amounts[index]);
    const draw = random();
    const count = draw < model.eventProbabilities[0] ? 1 : draw < model.eventProbabilities[1] ? 2 : 3;
    const eventCount = Math.ceil(count * Math.max(1, ages.length / 2));
    const first = eventCount > 1 ? random() : 1;
    const proportions = [first, ...Array(eventCount - 1).fill(eventCount > 1 ? (1 - first) / (eventCount - 1) : 0)];
    return { bills, proportions, total: cents(sum(bills)) };
  });
  if (targetAnnualBills == null) return years;
  if (!Number.isInteger(targetAnnualBills) || targetAnnualBills < 0 || targetAnnualBills > model.scenario.maxBills) {
    throw new RangeError('Invalid average annual medical-bill target');
  }

  const originalTotal = Math.round(sum(years.map(year => year.total)) * 100);
  if (!originalTotal) return years;
  const targetTotal = targetAnnualBills * years.length * 100;
  let originalSoFar = 0;
  let allocatedSoFar = 0;
  return years.map(year => {
    // Round the running allocation so the last sample lands on the exact target total.
    const bills = year.bills.map(bill => {
      originalSoFar += Math.round(bill * 100);
      const allocated = Math.round(originalSoFar / originalTotal * targetTotal);
      const scaledBill = (allocated - allocatedSoFar) / 100;
      allocatedSoFar = allocated;
      return scaledBill;
    });
    return { ...year, bills, total: cents(sum(bills)) };
  });
}

function serviceCopays(option, ages) {
  const terms = option.costSharing;
  if (option.source !== 'healthsherpa' || terms?.perEvent || terms?.individualCap != null || terms?.familyCap != null) return;
  const { allowedCeilings, other, ageBands, categoryAliases } = model.serviceCopays;
  const benefits = new Map();
  for (const { label, value } of option.details?.benefits ?? []) {
    const key = label.trim().toLowerCase().replace(/[\s/]+/g, '_');
    const category = Object.hasOwn(categoryAliases, key) ? categoryAliases[key] : key;
    if (/(?:^|_)(?:rx|drugs?|prescriptions?)(?:_|$)/.test(category) || benefits.has(category)) continue;
    const match = value.trim().match(fixedMedicalCopay);
    if (!match) continue;
    const amount = Number(match[1].replaceAll(',', ''));
    if (Number.isFinite(amount)) benefits.set(category, { amount, afterDeductible: match[2]?.toLowerCase() === 'after deductible' });
  }
  if (!benefits.size) return;
  const otherCount = [...benefits.keys()].filter(category => !Object.hasOwn(allowedCeilings, category)).length;
  const profiles = ages.map(age => {
    const { weights } = ageBands.find(band => age <= band.through) ?? ageBands.at(-1);
    return [...benefits].flatMap(([category, term]) => {
      const known = Object.hasOwn(allowedCeilings, category);
      const weight = known ? weights[category] ?? 0 : other.weight / otherCount;
      return weight ? [{ ...term, weight, ceiling: known ? allowedCeilings[category] : other.allowedCeiling }] : [];
    });
  });
  return profiles.some(profile => profile.length) ? profiles : undefined;
}

function estimateCopayPayments(bills, plan, profiles) {
  const portions = bills.map((bill, index) => {
    let standard = bill;
    let exemptCopays = 0;
    let afterDeductibleDifference = 0;
    for (const { ceiling, weight, amount, afterDeductible } of profiles[index]) {
      const allowed = Math.min(bill, ceiling);
      const copay = Math.min(allowed, amount);
      if (afterDeductible) {
        afterDeductibleDifference += weight * (copay - allowed * plan.coinsurance);
      } else {
        standard -= weight * allowed;
        exemptCopays += weight * copay;
      }
    }
    return { standard: Math.max(0, standard), exemptCopays, afterDeductibleDifference };
  });
  // Find the deductible share of the standard bills before applying the out-of-pocket limits.
  const uncapped = { ...plan, moop: Infinity, family: { ...plan.family, moop: Infinity } };
  const { members } = adjudicateHousehold(portions.map(({ standard }, index) => ({ id: String(index), allowed: standard })), uncapped);
  const payments = portions.map(({ standard, exemptCopays, afterDeductibleDifference }, index) => {
    const { deductible, oop } = members[index];
    const postDeductibleShare = standard ? (standard - deductible) / standard : 0;
    const payment = oop + exemptCopays + postDeductibleShare * afterDeductibleDifference;
    return Math.max(0, Math.min(bills[index], plan.moop, payment));
  });
  return Math.min(sum(payments), bills.length > 1 ? plan.family.moop : Infinity);
}

function estimatePayments(terms, year, copays) {
  const { bills, proportions } = year;
  const family = bills.length > 1;
  const plan = {
    deductible: terms.individualDeductible, moop: terms.individualMax,
    coinsurance: terms.coinsurance, hraThreshold: 0, hraCap: 0,
    family: { deductible: terms.familyDeductible, moop: terms.familyMax,
      deductibleType: terms.familyDeductibleType ?? 'embedded', hraThreshold: 0, hraCap: 0 },
  };
  if (copays) return estimateCopayPayments(bills, plan, copays);
  const payments = terms.perEvent
    ? bills.map((bill, index) => {
      const shares = index === 0 ? proportions : [1];
      return sum(shares.map(share => {
        const amount = bill * share;
        const deductible = Math.min(amount, plan.deductible);
        return Math.min(plan.moop, deductible + (amount - deductible) * plan.coinsurance);
      }));
    })
    : Object.values(adjudicateHousehold(bills.map((allowed, index) => ({ id: String(index), allowed })), plan).members)
      .map(member => member.oop);
  const covered = sum(bills.map((bill, index) => Math.min(bill - payments[index], terms.individualCap ?? Infinity)));
  return Math.max(0, year.total - Math.min(covered, family ? terms.familyCap ?? Infinity : Infinity));
}

function completeTerms(terms, family) {
  return terms && (!family || terms.perEvent || (terms.familyDeductible != null && terms.familyMax != null));
}

function summarizeRiskPool(annualPremium, totalBills, payments) {
  const paid = Math.max(0, totalBills - sum(payments));
  const share = totalBills > 0 ? Math.min(1, paid / totalBills) : undefined;
  return {
    averagePlanPaid: cents(paid / payments.length),
    ...(share !== undefined && { modeledActuarialValue: share }),
    ...(share > 0 && {
      annualPremiumPerActuarialValuePoint: cents(annualPremium / (share * 100)),
      premiumPerDollarPaid: cents(annualPremium / (paid / payments.length)),
    }),
  };
}

export function compareShopDeductibles(first, second) {
  if (!first?.riskPool || !second?.riskPool) return;
  const deductible = plan => plan.option.costSharing?.perEvent ? undefined : plan.option.costSharing?.individualDeductible;
  const firstAmount = deductible(first), secondAmount = deductible(second);
  if (!Number.isFinite(firstAmount) || !Number.isFinite(secondAmount) || firstAmount === secondAmount) return;
  const [lower, higher] = firstAmount < secondAmount ? [first, second] : [second, first];
  const difference = Math.abs(firstAmount - secondAmount);
  const premiumDifference = cents(lower.annualPremium - higher.annualPremium);
  return {
    lowerPlanKey: lower.key, higherPlanKey: higher.key, basis: 'individual',
    deductibleReduction: cents(difference), annualPremiumDifference: premiumDifference,
    annualPremiumPerDeductibleDollar: cents(premiumDifference / difference),
    averageHouseholdPaymentSavings: cents(higher.averagePayments - lower.averagePayments),
    projectedAnnualCostDifference: cents(lower.average - higher.average),
  };
}

/** @param {number} [targetAnnualBills] */
export function projectShopExclusions(option, ages, excludedPercent, simulationSeed = model.seed, targetAnnualBills) {
  const terms = option?.costSharing;
  if (!completeTerms(terms, ages.length > 1) || !Number.isInteger(excludedPercent) || excludedPercent < 0 || excludedPercent > 100) return;
  const years = simulateYears(ages, simulationSeed, targetAnnualBills);
  const copays = serviceCopays(option, ages);
  const annualPremium = cents(option.monthlyPremium * model.months);
  const totalBills = sum(years.map(year => year.total));
  let totalExcluded = 0;
  const payments = years.map(year => {
    const bills = year.bills.map(bill => cents(bill * (100 - excludedPercent) / 100));
    const total = cents(sum(bills));
    const excluded = cents(year.total - total);
    totalExcluded += excluded;
    return excluded + estimatePayments(terms, { ...year, bills, total }, copays);
  });
  const annualTotals = payments.map(payment => cents(annualPremium + payment));
  return {
    optionKey: shopOptionKey(option), excludedPercent, averageExcludedBills: cents(totalExcluded / years.length),
    averageHouseholdPaid: cents(sum(payments) / years.length),
    averageAnnualCost: cents(sum(annualTotals) / years.length),
    highestAnnualCost: Math.max(...annualTotals), riskPool: summarizeRiskPool(annualPremium, totalBills, payments),
  };
}

/** @param {number} [targetAnnualBills] */
export function projectShopCosts(options, ages, simulationSeed = model.seed, targetAnnualBills) {
  const years = simulateYears(ages, simulationSeed, targetAnnualBills);
  const totalBills = sum(years.map(year => year.total));
  const bands = new Map([...model.spendBands, Infinity].map(upper => [upper, []]));
  years.forEach((year, index) => {
    bands.get(model.spendBands.find(upper => year.total <= upper) ?? Infinity).push(index);
  });
  const plans = options.map(option => {
    const terms = option.costSharing;
    const key = shopOptionKey(option);
    const annualPremium = cents(option.monthlyPremium * model.months);
    if (!completeTerms(terms, ages.length > 1)) return { key, option, annualPremium };
    const copays = serviceCopays(option, ages);
    const payments = years.map(year => estimatePayments(terms, year, copays));
    const totals = payments.map(payment => cents(annualPremium + payment));
    const cumulative = cents(sum(totals));
    const average = cents(cumulative / years.length);
    return { key, option, annualPremium, annualTotals: totals, cumulative, average, averagePayments: cents(sum(payments) / years.length),
      riskPool: summarizeRiskPool(annualPremium, totalBills, payments),
      worst: Math.max(...totals), cheaperYears: totals.filter((cost, index) => cost < years[index].total).length,
      bands: Array.from(bands.values(), indexes =>
        indexes.length ? cents(sum(indexes.map(index => totals[index])) / indexes.length) : null) };
  }).sort((a, b) => (a.average ?? Infinity) - (b.average ?? Infinity) || planOrder(a, b));
  const sorted = years.map(year => year.total).sort((a, b) => b - a);
  const spendingSlice = (percentile, totals, lowest = false) => {
    const spend = sum(totals);
    return { percentile, lowest, average: cents(spend / totals.length), share: totalBills ? Math.min(1, spend / totalBills) : 0 };
  };
  const half = model.distributionPercentiles[0];
  const distribution = [
    spendingSlice(half, sorted.slice(-Math.ceil(years.length * half / 100)), true),
    ...model.distributionPercentiles.map(percentile =>
      spendingSlice(percentile, sorted.slice(0, Math.ceil(years.length * percentile / 100)))),
  ];
  return {
    plans, cumulativeUninsured: cents(totalBills), averageUninsured: cents(totalBills / years.length), worstUninsured: cents(sorted[0]),
    distribution, annualBills: years.map(year => cents(year.total)),
    bands: Array.from(bands, ([upper, indexes]) => ({ upper, count: indexes.length })),
  };
}

export function projectShopScenario(plans, ages, total, events) {
  const bills = ages.map(() => total / ages.length);
  const year = { bills, total, proportions: Array(events).fill(1 / events) };
  return plans.map(plan => ({
    ...plan, scenario: plan.average === undefined ? undefined
      : cents(plan.annualPremium + estimatePayments(plan.option.costSharing, year, serviceCopays(plan.option, ages))),
  })).sort((a, b) => (a.scenario ?? Infinity) - (b.scenario ?? Infinity) || planOrder(a, b));
}
