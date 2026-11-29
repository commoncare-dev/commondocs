// SPDX-License-Identifier: CC0-1.0
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const authority = {
  cafeteria: "https://www.irs.gov/irb/2007-39_IRB",
  key: "https://uscode.house.gov/us/usc/119-124/t26/s125/",
  classification: "https://www.ecfr.gov/current/title-26/section-1.410(b)-4",
  medical: "https://www.ecfr.gov/current/title-26/section-1.105-11",
  dependentCare: "https://www.irs.gov/irb/2026-37_irb",
  aca: "https://www.ecfr.gov/current/title-26/section-54.4980H-4",
};

function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function known(value) {
  return value !== undefined && value !== null;
}

function isoDate(value, field) {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`${field} must be a valid YYYY-MM-DD date`);
  }
}

function validate(row, fields, scope) {
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error(`${scope} must be an object`);
  for (const [field, value] of Object.entries(row)) {
    if (!Object.hasOwn(fields, field)) throw new Error(`Unknown field ${scope}.${field}`);
    if (!known(value)) continue;
    const kind = fields[field];
    if ((kind === "cents" || kind === "count") && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error(`${scope}.${field} must be a nonnegative safe integer`);
    }
    if (kind === "boolean" && typeof value !== "boolean") throw new Error(`${scope}.${field} must be a boolean`);
    if (kind === "string" && !nonempty(value)) throw new Error(`${scope}.${field} must be a nonempty string`);
  }
}

function readCases(cases, fields, rows, name) {
  if (cases === undefined) return [];
  if (!Array.isArray(cases)) throw new Error(`${name} must be an array`);
  const ids = new Set();
  for (const item of cases) {
    validate(item, { id: "string", evidenceRef: "string", census: "array", ...fields }, name);
    if (!nonempty(item.id) || ids.has(item.id)) throw new Error(`${name} requires distinct case IDs`);
    ids.add(item.id);
    if (!known(item.census)) continue;
    if (!Array.isArray(item.census)) throw new Error(`${name}.${item.id}.census must be an array`);
    const employees = new Set();
    for (const row of item.census) {
      validate(row, { id: "string", ...rows }, `${name}.${item.id}.census`);
      if (!nonempty(row.id) || employees.has(row.id)) throw new Error(`${name}.${item.id} requires distinct employee IDs`);
      employees.add(row.id);
    }
  }
  return cases;
}

function percentage(numerator, denominator) {
  if (denominator === 0n) return null;
  const points = (20_000n * numerator + denominator) / (2n * denominator);
  return `${points / 100n}.${String(points % 100n).padStart(2, "0")}`;
}

function centsSum(rows, field) {
  return rows.reduce((total, row) => total + BigInt(row[field]), 0n);
}

function rowsFor(item, required, includeField) {
  if (!item.census?.length || !item.evidenceRef) return null;
  if (includeField && item.census.some((row) => !known(row[includeField]))) return null;
  const selected = includeField ? item.census.filter((row) => row[includeField]) : item.census;
  return selected.some((row) => required.some((field) => !known(row[field]))) ? null : selected;
}

function emitFor(findings, item, regime) {
  return (ruleId, status, reason, metrics = {}, relatedAuthority = []) => findings.push({
    caseId: item.id, ruleId, status, reason, metrics,
    evidenceRef: item.evidenceRef ?? null, authority: [authority[regime], ...relatedAuthority],
  });
}

function assessed(item, field) {
  if (!item.evidenceRef || !known(item[field])) return "missing_evidence";
  return item[field] ? "pass" : "fail";
}

function cafeteriaEligibility(item, emit) {
  const id = "section125.eligibility-ratio";
  const rows = rowsFor(item, ["highlyCompensatedIndividual", "benefiting"], "includeInEligibility");
  if (!rows) {
    emit(id, "missing_evidence", "Supply the reviewed eligibility census and each person’s classification and access.");
    return;
  }

  const high = rows.filter((row) => row.highlyCompensatedIndividual);
  const other = rows.filter((row) => !row.highlyCompensatedIndividual);
  const highRate = BigInt(high.filter((row) => row.benefiting).length);
  const otherRate = BigInt(other.filter((row) => row.benefiting).length);
  if (!high.length || !other.length || !highRate) {
    emit(id, "review_required", "A comparison group or the highly compensated benefiting rate is zero. Document the eligibility conclusion for this population.", {
      highlyCompensated: high.length, other: other.length,
      highlyCompensatedBenefiting: Number(highRate), otherBenefiting: Number(otherRate),
    });
    return;
  }

  const concentration = Math.floor(100 * other.length / rows.length);
  const reduction = 75 * Math.max(0, concentration - 60);
  const safe = 5000 - reduction;
  const minimum = Math.max(2000, 4000 - reduction);
  const numerator = otherRate * BigInt(high.length);
  const denominator = highRate * BigInt(other.length);
  const ratio = percentage(numerator, denominator);
  // The classification regulation rounds the ratio percentage to the nearest hundredth.
  const rounded = (20_000n * numerator + denominator) / (2n * denominator);
  const status = rounded >= BigInt(safe) ? "pass" : rounded < BigInt(minimum) ? "fail" : "review_required";
  const reasons = {
    pass: "The eligibility ratio meets the numerical safe harbor.",
    fail: "The eligibility ratio falls below the unsafe-harbor floor under this method.",
    review_required: "The ratio reaches the unsafe-harbor component but falls short of the safe harbor. Document how the classification rule applies.",
  };
  emit(id, status, reasons[status], {
    highlyCompensated: high.length, other: other.length,
    highlyCompensatedBenefiting: Number(highRate), otherBenefiting: Number(otherRate),
    highlyCompensatedBenefitingPercent: percentage(highRate, BigInt(high.length)),
    otherBenefitingPercent: percentage(otherRate, BigInt(other.length)),
    otherConcentrationPercent: percentage(BigInt(other.length), BigInt(rows.length)),
    ratioPercent: ratio, safeHarborPercent: (safe / 100).toFixed(2), unsafeHarborPercent: (minimum / 100).toFixed(2),
  }, [authority.classification]);
}

function cafeteriaUtilization(item, emit) {
  const id = "section125.contribution-and-benefit-utilization";
  const field = {
    "qualified-benefits": "qualifiedBenefitsElectedCents",
    "employer-contributions": "employerContributionsUsedCents",
  }[item.utilizationBasis];
  const rows = field && rowsFor(item, ["highlyCompensatedParticipant", "compensationCents", field], "includeInUtilization");
  if (!rows) {
    emit(id, "missing_evidence", "Supply the selected utilization basis, scoped participant census, elected amounts, and applicable compensation.");
    return;
  }
  const high = rows.filter((row) => row.highlyCompensatedParticipant);
  const other = rows.filter((row) => !row.highlyCompensatedParticipant);
  const highPay = centsSum(high, "compensationCents");
  const otherPay = centsSum(other, "compensationCents");
  const highUsed = centsSum(high, field);
  const otherUsed = centsSum(other, field);
  if (!highPay || !otherPay) {
    emit(id, "review_required", "At least one participant group has zero aggregate compensation. Document the treatment of that group.");
    return;
  }
  const favorsHigh = highUsed * otherPay > otherUsed * highPay;
  emit(id, favorsHigh ? "fail" : "pass",
    favorsHigh ? "Highly compensated participants used a greater share of aggregate compensation under the selected method."
      : "The highly compensated utilization rate does not exceed the other participant rate.", {
      basis: item.utilizationBasis,
      highlyCompensatedCount: high.length, otherCount: other.length,
      highlyCompensatedCompensationCents: String(highPay), otherCompensationCents: String(otherPay),
      highlyCompensatedUtilizedCents: String(highUsed), otherUtilizedCents: String(otherUsed),
      highlyCompensatedUtilizationPercent: percentage(highUsed, highPay),
      otherUtilizationPercent: percentage(otherUsed, otherPay),
    });
}

function concentration(item, emit, id, amountField, groupField, poolField, groupName, sources) {
  const rows = rowsFor(item, [amountField, groupField], poolField);
  if (!rows) {
    emit(id, "missing_evidence", "Supply the complete benefits pool, benefit amounts, and recipient classifications.", {}, sources);
    return;
  }
  const total = centsSum(rows, amountField);
  const group = centsSum(rows.filter((row) => row[groupField]), amountField);
  if (!total) {
    emit(id, "review_required", "No reportable benefits are in the pool. Confirm applicability and the benefits ledger.", {}, sources);
    return;
  }
  const failed = 4n * group > total;
  emit(id, failed ? "fail" : "pass", `${groupName} received ${failed ? "more than" : "at most"} 25% of the benefits pool.`, {
    groupBenefitCents: String(group), totalBenefitCents: String(total), groupPercent: percentage(group, total),
  }, sources);
}

function testCafeteria(item, findings) {
  const emit = emitFor(findings, item, "cafeteria");
  cafeteriaEligibility(item, emit);
  emit("section125.eligibility-terms", assessed(item, "eligibilityTermsNondiscriminatory"),
    "Review reasonable classifications and relative access to actual benefit offers, including premiums and flex credits.");
  cafeteriaUtilization(item, emit);
  emit("section125.availability-and-operation", assessed(item, "availabilityAndOperationNondiscriminatory"),
    "Review uniform opportunities and actual operation, including exceptions, waivers, and payroll practices.");
  concentration(item, emit, "section125.key-concentration", "statutoryNontaxableBenefitsCents",
    "keyEmployee", "includeInConcentration", "Key employees", [authority.key]);
}

function testMedical(item, findings) {
  const emit = emitFor(findings, item, "medical");
  const rows = rowsFor(item, ["eligible", "benefiting"], "includeInEligibility");
  let status = "missing_evidence";
  let reason = "Supply the reviewed eligibility population with verified eligibility and actual coverage.";
  let metrics = {};
  if (rows?.length) {
    const included = BigInt(rows.length);
    const eligible = BigInt(rows.filter((row) => row.eligible).length);
    const covered = BigInt(rows.filter((row) => row.benefiting).length);
    const seventy = 100n * covered >= 70n * included;
    const seventyEighty = 100n * eligible >= 70n * included && 100n * covered >= 80n * eligible;
    metrics = { included: rows.length, eligible: Number(eligible), benefiting: Number(covered), seventy, seventyEighty };
    if (seventy || seventyEighty) {
      status = "pass";
      reason = "The population satisfies a numerical eligibility test.";
    } else if (known(item.classificationNondiscriminatory)) {
      status = item.classificationNondiscriminatory ? "pass" : "fail";
      reason = "The numerical routes did not pass. Result uses the documented alternative classification determination.";
    } else {
      status = "review_required";
      reason = "The numerical routes did not pass. Evaluate the alternative classification route.";
    }
  }
  emit("section105h.eligibility", status, reason, metrics);
  emit("section105h.benefits", assessed(item, "benefitsNondiscriminatory"),
    "Compare available reimbursement terms and limits for employees and dependents and review actual administration.");
}

function testDependentCare(item, findings) {
  const emit = emitFor(findings, item, "dependentCare");
  emit("section129.eligibility", assessed(item, "eligibilityNondiscriminatory"),
    "Use the documented eligibility determination under the selected §129 method.");
  emit("section129.contributions-and-benefits", assessed(item, "benefitTermsNondiscriminatory"),
    "Review DCAP contribution and benefit terms and their administration.");
  concentration(item, emit, "section129.owner-concentration", "assistanceCents",
    "principalOwnerGroup", null, "Principal owners and their applicable spouses and dependents", []);
  const id = "section129.average-benefits";
  if (item.averageMethod !== "proposed-2026") {
    emit(id, "review_required", "Confirm whether the employer uses the 2026 proposed method or document the average-benefits determination separately.");
    return;
  }
  const rows = rowsFor(item, ["highlyCompensatedEmployee", "assistanceCents"], "includeInAverage");
  if (!rows) {
    emit(id, "missing_evidence", "Supply the reviewed average-benefits population and dependent care assistance from all employer programs.");
    return;
  }
  const recipients = rows.filter((row) => row.assistanceCents > 0);
  const high = recipients.filter((row) => row.highlyCompensatedEmployee);
  const other = recipients.filter((row) => !row.highlyCompensatedEmployee);
  if (!high.length || !other.length) {
    emit(id, "review_required", "At least one group has no positive benefits. Document the applicable test treatment.");
    return;
  }
  const highCents = centsSum(high, "assistanceCents");
  const otherCents = centsSum(other, "assistanceCents");
  const numerator = otherCents * BigInt(high.length);
  const denominator = highCents * BigInt(other.length);
  const passed = numerator * 100n >= denominator * 55n;
  emit(id, passed ? "pass" : "fail", `The NHCE average is ${passed ? "at least" : "below"} 55% of the HCE average.`, {
    highRecipients: high.length, otherRecipients: other.length,
    highAssistanceCents: String(highCents), otherAssistanceCents: String(otherCents),
    ratioPercent: percentage(numerator, denominator),
  });
}

function testAcaOffer(item, findings) {
  const emit = emitFor(findings, item, "aca");
  const id = "section4980h.monthly-offer-threshold";
  const { month, fullTimeEmployees, qualifyingOffers } = item;
  if (known(qualifyingOffers) && known(fullTimeEmployees) && qualifyingOffers > fullTimeEmployees) {
    throw new Error(`Qualifying offers exceed the employee count for ${item.id}`);
  }
  if (!item.evidenceRef || !known(fullTimeEmployees) || !known(qualifyingOffers)) {
    emit(id, "missing_evidence", "Supply verified ALE-member counts for the month.", { month });
    return;
  }
  if (!fullTimeEmployees) {
    emit(id, "review_required", "The employee count is zero. Confirm applicability and exclusions for this ALE member and month.", { month });
    return;
  }
  const omitted = fullTimeEmployees - qualifyingOffers;
  const meets95 = 100n * BigInt(qualifyingOffers) >= 95n * BigInt(fullTimeEmployees);
  const meetsFive = omitted <= 5;
  emit(id, meets95 || meetsFive ? "pass" : "fail", "Checks the §4980H(a) monthly offer threshold only.", {
    month, fullTimeEmployees, qualifyingOffers, omitted, offerPercent: percentage(BigInt(qualifyingOffers), BigInt(fullTimeEmployees)),
    meets95, meetsFive,
  });
}

export function evaluatePlan(input) {
  validate(input, {
    planId: "string", planYearStart: "string", planYearEnd: "string", asOf: "string",
    mode: "string", cafeteria: "array", selfInsuredMedical: "array", dependentCare: "array", acaOffer: "array",
  }, "input");
  if (!nonempty(input.planId)) throw new Error("planId is required");
  for (const field of ["planYearStart", "planYearEnd", "asOf"]) isoDate(input[field], field);
  if (input.planYearEnd < input.planYearStart) throw new Error("planYearEnd cannot precede planYearStart");
  if (!["projection", "actual"].includes(input.mode)) throw new Error("mode must be projection or actual");
  if (input.mode === "actual" && input.asOf < input.planYearEnd) throw new Error("Actual results require the complete plan year");

  const cafeteria = readCases(input.cafeteria, {
    eligibilityTermsNondiscriminatory: "boolean", availabilityAndOperationNondiscriminatory: "boolean",
    utilizationBasis: "string",
  }, {
    includeInEligibility: "boolean", highlyCompensatedIndividual: "boolean", benefiting: "boolean",
    includeInUtilization: "boolean", highlyCompensatedParticipant: "boolean", compensationCents: "cents",
    qualifiedBenefitsElectedCents: "cents", employerContributionsUsedCents: "cents",
    includeInConcentration: "boolean", keyEmployee: "boolean", statutoryNontaxableBenefitsCents: "cents",
  }, "cafeteria");
  const medical = readCases(input.selfInsuredMedical, {
    classificationNondiscriminatory: "boolean", benefitsNondiscriminatory: "boolean",
  }, {
    includeInEligibility: "boolean", eligible: "boolean", benefiting: "boolean",
  }, "selfInsuredMedical");
  const dependentCare = readCases(input.dependentCare, {
    eligibilityNondiscriminatory: "boolean", benefitTermsNondiscriminatory: "boolean", averageMethod: "string",
  }, {
    assistanceCents: "cents", principalOwnerGroup: "boolean",
    includeInAverage: "boolean", highlyCompensatedEmployee: "boolean",
  }, "dependentCare");
  const acaOffer = input.acaOffer ?? [];
  if (!Array.isArray(acaOffer) || input.acaOffer === null) throw new Error("acaOffer must be an array");
  const offerCases = new Set();
  for (const item of acaOffer) {
    validate(item, { id: "string", evidenceRef: "string", month: "string", fullTimeEmployees: "count", qualifyingOffers: "count" },
      "acaOffer");
    isoDate(`${item.month}-01`, "acaOffer.month");
    if (item.month < input.planYearStart.slice(0, 7) || item.month > input.planYearEnd.slice(0, 7)) {
      throw new Error("acaOffer.month must overlap the tested plan year");
    }
    const key = JSON.stringify([item.id, item.month]);
    if (!nonempty(item.id) || offerCases.has(key)) throw new Error("Supply one ACA offer case per employer ID and month");
    offerCases.add(key);
  }
  if (!cafeteria.length && !medical.length && !dependentCare.length && !acaOffer.length) {
    throw new Error("Supply at least one applicable test case");
  }
  const findings = [];
  for (const test of cafeteria) {
    if (known(test.utilizationBasis) && !["qualified-benefits", "employer-contributions"].includes(test.utilizationBasis)) {
      throw new Error("Unknown cafeteria utilizationBasis");
    }
    testCafeteria(test, findings);
  }
  for (const test of medical) {
    if (test.census?.some((row) => row.includeInEligibility && row.benefiting && row.eligible === false)) {
      throw new Error(`Self-insured medical case ${test.id} has a benefiting employee marked ineligible`);
    }
    testMedical(test, findings);
  }
  for (const test of dependentCare) {
    if (known(test.averageMethod) && test.averageMethod !== "proposed-2026") throw new Error("Unknown dependent care averageMethod");
    testDependentCare(test, findings);
  }
  for (const test of acaOffer) testAcaOffer(test, findings);
  const status = ["fail", "review_required", "missing_evidence", "pass"].find((state) =>
    findings.some((finding) => finding.status === state));
  return {
    planId: input.planId, planYearStart: input.planYearStart, planYearEnd: input.planYearEnd,
    asOf: input.asOf, mode: input.mode, status, findings,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: node test-plan.mjs <assessment.json>");
    const result = evaluatePlan(JSON.parse(await readFile(process.argv[2], "utf8")));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
