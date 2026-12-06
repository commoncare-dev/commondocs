import model from './engine/model.json' with { type: 'json' };
import {
  compareShopDeductibles, projectShopCosts, projectShopExclusions, projectShopScenario,
  shopOptionKey, shopOptionsWithTaxCredits,
} from './engine/project-costs.mjs';

const maxAmount = Number.MAX_SAFE_INTEGER / (100 * model.months * model.years);
const optionTypes = model.types.map(({ id }) => id);

function check(condition, message) {
  if (!condition) throw new TypeError(message);
}

function fields(value, path, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value), `${path} must be an object`);
  for (const key of Object.keys(value)) {
    check(allowed.includes(key), `${path} has an unknown field: ${key}`);
  }
}

function number(value, path, min, max, integer = false) {
  check(Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)),
    `${path} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}`);
}

function validateOption(option, path) {
  fields(option, path, ['id', 'name', 'source', 'type', 'monthlyPremium', 'monthlyPremiumWithTaxCredits', 'costSharing', 'details']);
  check(typeof option.id === 'string' && /^[a-z0-9][a-z0-9_.-]*$/i.test(option.id), `${path}.id must be a simple identifier`);
  check(typeof option.name === 'string' && option.name.trim(), `${path}.name is required`);
  check(['healthsherpa', 'private'].includes(option.source), `${path}.source must be healthsherpa or private`);
  check(optionTypes.includes(option.type), `${path}.type must be one of ${optionTypes.join(', ')}`);
  check(option.source !== 'healthsherpa' || option.type === 'aca', `${path}.source healthsherpa requires type aca`);
  number(option.monthlyPremium, `${path}.monthlyPremium`, 0, maxAmount);
  if (option.monthlyPremiumWithTaxCredits !== undefined) {
    check(option.type === 'aca', `${path} tax-credit pricing requires type aca`);
    number(option.monthlyPremiumWithTaxCredits, `${path}.monthlyPremiumWithTaxCredits`, 0, option.monthlyPremium);
  }
  if (option.costSharing !== undefined) {
    const terms = option.costSharing;
    const optionalAmounts = ['familyDeductible', 'familyMax', 'individualCap', 'familyCap'];
    fields(terms, `${path}.costSharing`, ['individualDeductible', 'individualMax', 'coinsurance',
      'perEvent', 'familyDeductibleType', ...optionalAmounts]);
    for (const key of ['individualDeductible', 'individualMax', ...optionalAmounts.filter(key => terms[key] !== undefined)]) {
      number(terms[key], `${path}.costSharing.${key}`, 0, maxAmount);
    }
    number(terms.coinsurance, `${path}.costSharing.coinsurance`, 0, 1);
    check(terms.perEvent === undefined || typeof terms.perEvent === 'boolean', `${path}.costSharing.perEvent must be boolean`);
    check(terms.familyDeductibleType === undefined || ['embedded', 'aggregate'].includes(terms.familyDeductibleType),
      `${path}.costSharing.familyDeductibleType must be embedded or aggregate`);
  }
  if (option.details !== undefined) {
    fields(option.details, `${path}.details`, ['benefits']);
    check(Array.isArray(option.details.benefits), `${path}.details.benefits must be an array`);
    for (const benefit of option.details.benefits) {
      fields(benefit, `${path}.details.benefits entry`, ['label', 'value']);
      check(typeof benefit.label === 'string' && typeof benefit.value === 'string',
        `${path}.details.benefits entries require string labels and values`);
    }
  }
}

function percentile95(totals) {
  return [...totals].sort((first, second) => first - second)[Math.ceil(totals.length * 0.95) - 1];
}

/** Compare one household's normalized options in USD using the CommonCare Shop cost model. */
export function analyzeCoverage(request) {
  fields(request, 'request', ['ages', 'options', 'seed', 'useTaxCredits', 'scenario', 'deductibleComparison', 'exclusionScenario']);
  const { ages, options, seed = model.seed, useTaxCredits = false, scenario, deductibleComparison, exclusionScenario } = request;
  check(Array.isArray(ages) && ages.length > 0, 'ages must contain at least one age');
  for (const [index, age] of ages.entries()) number(age, `ages[${index}]`, 0, 120, true);
  number(seed, 'seed', 0, model.sampling.modulus - 1, true);
  check(typeof useTaxCredits === 'boolean', 'useTaxCredits must be boolean');
  check(Array.isArray(options), 'options must be an array');
  for (const [index, option] of options.entries()) validateOption(option, `options[${index}]`);
  const inputByKey = new Map(options.map(option => [shopOptionKey(option), option]));
  check(inputByKey.size === options.length, 'options must have unique source:id keys');

  if (scenario !== undefined) {
    fields(scenario, 'scenario', ['bills', 'events']);
    number(scenario.bills, 'scenario.bills', 0, model.scenario.maxBills);
    number(scenario.events, 'scenario.events', 1, model.scenario.maxEvents, true);
  }
  if (deductibleComparison !== undefined) {
    check(Array.isArray(deductibleComparison) && deductibleComparison.length === 2 &&
      deductibleComparison[0] !== deductibleComparison[1] && deductibleComparison.every(key => inputByKey.has(key)),
    'deductibleComparison must contain two distinct option keys from options');
  }
  if (exclusionScenario !== undefined) {
    fields(exclusionScenario, 'exclusionScenario', ['optionKey', 'excludedPercent']);
    check(inputByKey.has(exclusionScenario.optionKey), 'exclusionScenario.optionKey must refer to an option');
    number(exclusionScenario.excludedPercent, 'exclusionScenario.excludedPercent', 0, 100, true);
  }

  const pricedOptions = shopOptionsWithTaxCredits(options, useTaxCredits);
  const { plans, bands, ...report } = projectShopCosts(pricedOptions, ages, seed);
  const ranked = scenario ? projectShopScenario(plans, ages, scenario.bills, scenario.events) : plans;
  const byKey = new Map(plans.map(plan => [plan.key, plan]));
  const deductible = deductibleComparison &&
    compareShopDeductibles(...deductibleComparison.map(key => byKey.get(key)));
  const exclusion = exclusionScenario &&
    projectShopExclusions(byKey.get(exclusionScenario.optionKey).option, ages, exclusionScenario.excludedPercent, seed);

  return {
    modelVersion: model.version,
    seed,
    years: model.years,
    ages: [...ages],
    currency: 'USD',
    useTaxCredits,
    ...report,
    p95Uninsured: percentile95(report.annualBills),
    bands: bands.map(({ upper, count }) => ({ upper: Number.isFinite(upper) ? upper : null, count })),
    ...(scenario && { scenario }),
    ...(deductibleComparison && { deductibleComparison: deductible ?? null }),
    ...(exclusionScenario && { exclusionScenario: exclusion ?? null }),
    plans: ranked.map(plan => {
      const quoted = inputByKey.get(plan.key);
      const taxCreditApplied = useTaxCredits && quoted.monthlyPremiumWithTaxCredits !== undefined;
      return {
        ...plan,
        quotedMonthlyPremium: quoted.monthlyPremium,
        pricingBasis: taxCreditApplied ? 'quoted-after-tax-credits' : 'gross',
        ...(plan.annualTotals ? { p95AnnualCost: percentile95(plan.annualTotals) } : {
          unrankedReason: plan.option.costSharing ? 'missing-family-terms' : 'missing-cost-sharing',
        }),
      };
    }),
  };
}
