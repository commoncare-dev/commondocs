// SPDX-License-Identifier: CC0-1.0
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { renderInterpolatedTemplate } from "../../../scripts/generate-interpolated-docs.mjs";

import { evaluateOperationalEvents, operationalEvents, shiftDate } from "./notice-events.mjs";

import { continuationRegimes, evaluateStateContinuation, stateContinuationEvents } from "./state-continuation.mjs";

const here = new URL("./", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const chip = await readJson(new URL("data/chip-programs.json", here));
const zipStates = new Map();
const states = new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY AS GU MP PR VI".split(" "));
for (const [state, zipCodes] of Object.entries(await readJson(new URL("data/zcta-states.json", here)))) {
  for (const zip of zipCodes.split(" ")) {
    if (!zipStates.has(zip)) zipStates.set(zip, []);
    zipStates.get(zip).push(state);
  }
}

export const noticeCatalog = Object.freeze(Object.fromEntries([
  "employer-chip", "medicare-part-d-creditable", "medicare-part-d-noncreditable",
  "whcra-annual", "whcra-enrollment", "hipaa-special-enrollment",
  "marketplace-offer", "marketplace-no-offer", "cobra-general", "cobra-election",
  "cobra-unavailability", "cobra-early-termination", "ca-cobra-employer-report", "ny-employment-termination", "oh-continuation-election",
].map((id) => [id, `models/${id}.md`]).concat([
  ["sbc", "models/source/cms-sbc-template.pdf"],
])));

export function resolveNotice(idOrPath) {
  const id = Object.keys(noticeCatalog).find((id) =>
    [id, noticeCatalog[id], `./${noticeCatalog[id]}`, `guides/compliance/notices/${noticeCatalog[id]}`].includes(idOrPath));
  if (!id) throw new Error(`Unknown notice ID or model path: ${idOrPath}`);
  return { id, path: noticeCatalog[id] };
}

export async function renderNotice(idOrPath, values) {
  const { id, path } = resolveNotice(idOrPath);
  if (id.startsWith("marketplace-") && values.plan?.marketplace?.offersHealthPlan !== (id === "marketplace-offer")) {
    throw new Error("Marketplace variant must match whether the employer offers coverage");
  }
  if (id === "ny-employment-termination") {
    date(values.notice?.date, "notice.date");
    date(values.event?.date, "employment termination date");
    validateBenefitCancellations(values.event?.benefitCancellations);
  }
  if (id === "oh-continuation-election") {
    date(values.notice?.date, "notice.date");
    date(values.event?.coverageLossOn, "coverage loss date");
    validateMonthlyContribution(values.event?.monthlyContribution);
  }
  if (id === "cobra-election") {
    const sent = date(values.notice?.date, "notice.date");
    const loss = date(values.event?.coverageLossOn, "event.coverageLossOn");
    const electBy = date(values.event?.details?.electBy, "event.details.electBy");
    if (electBy < shiftDate(sent > loss ? sent : loss, 60)) {
      throw new Error("COBRA election deadline must allow at least 60 days from the later of furnishing or coverage loss");
    }
  }
  if (id === "cobra-early-termination") date(values.event?.terminationOn, "event.terminationOn");
  if (id === "sbc") throw new Error("Use the completed standard SBC for the benefit package");
  if (id.startsWith("medicare-part-d-")) {
    date(values.notice?.date, "notice.date");
    const expected = id === "medicare-part-d-creditable" ? "creditable" : "non-creditable";
    if (values.drugOption?.status !== expected) throw new Error(`This model requires a confirmed ${expected} drug option`);
    const coverageOn = date(values.notice.coverageOn, "notice.coverageOn");
    if (values.drugOption.effectiveOn > coverageOn || values.drugOption.endsOn <= coverageOn) {
      throw new Error("Part D coverage date is outside the drug option’s confirmed period");
    }
  }
  if (id === "hipaa-special-enrollment") {
    for (const [field, minimum] of [["specialEnrollmentDays", 30], ["medicaidChipEnrollmentDays", 60]]) {
      const days = values.plan?.[field];
      if (!Number.isInteger(days) || days < minimum) throw new Error(`plan.${field} must be an integer at least ${minimum}`);
    }
  }
  const template = await readFile(new URL(path, here), "utf8");
  const { content } = renderInterpolatedTemplate(template.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ""), values, {
    validateValue(value, name) {
      if (typeof value !== "number" && !nonempty(value)) throw new Error(`Expected a nonempty value for ${name}`);
    },
  });
  return content.trimStart();
}

const roles = new Set(["employee", "spouse", "dependent", "retiree", "cobra", "other"]);
const drugStatuses = new Set(["creditable", "non-creditable", "unknown"]);
const medicareEvents = new Set(["part-d-initial-enrollment", "drug-enrollment", "drug-status-change", "part-d-request"]);

function date(value, field) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${field} must be an ISO date (YYYY-MM-DD)`);
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`${field} must be a valid calendar date`);
  }
  return value;
}

function stateOf(person) {
  const candidates = zipStates.get(person.zip?.slice(0, 5)) ?? [];
  if (person.state !== undefined) {
    if (!states.has(person.state)) throw new Error(`Invalid residence state for ${person.id}`);
    const zipConflict = candidates.length && !candidates.includes(person.state);
    return { state: person.state, source: "residence", ...(zipConflict ? { zipConflict: [...candidates] } : {}) };
  }
  if (candidates.length === 1) return { state: candidates[0], source: "census-zcta" };
  return { state: null, source: candidates.length ? "ambiguous-zip" : "unresolved-zip", candidates: [...candidates] };
}

function validate(input) {
  if (!input || typeof input !== "object") throw new Error("Input must be an object");
  date(input.asOf, "asOf");
  keys(input, ["asOf", "documentDate", "annual", "plan", "people", "deliveryHistory", "businessClosedDates"], "input");
  if (input.documentDate !== undefined) date(input.documentDate, "documentDate");
  if (input.businessClosedDates !== undefined) {
    if (!Array.isArray(input.businessClosedDates)) throw new Error("businessClosedDates must be an array");
    for (const closedOn of input.businessClosedDates) date(closedOn, "businessClosedDates entry");
  }
  if (!Array.isArray(input.people)) throw new Error("people must be an array");
  const { plan = {}, annual = {} } = input;
  for (const [name, value] of [["plan", plan], ["annual", annual]]) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${name} must be an object`);
  }
  keys(annual, ["chipDate", "chipSourcesVerifiedOn", "medicareYear", "medicareCoverageOn", "whcraDate"], "annual");
  keys(plan, ["id", "sponsorName", "medicalCareStates", "chipDistribution", "whcraApplies", "hipaaSpecialEnrollmentApplies",
    "specialEnrollmentDays", "medicaidChipEnrollmentDays", "whcraCostSharing", "contact", "drugOptions",
    "marketplaceNoticeApplies", "marketplace", "cobraApplies", "cobraSubjectOn", "cobraEmployerIsAdministrator",
    "cobraStartsAtCoverageLoss", "cobra", "sbcApplies", "benefitOptions"], "plan");
  if (plan.marketplace !== undefined) {
    if (!plan.marketplace || typeof plan.marketplace !== "object" || Array.isArray(plan.marketplace)) {
      throw new Error("marketplace must be an object");
    }
    keys(plan.marketplace, ["offersHealthPlan", "ein", "address", "phone", "contactName", "contactPhone", "contactEmail",
      "employeeEligibility", "dependentEligibility", "minimumValueAndAffordability"], "marketplace");
    if (plan.marketplace.offersHealthPlan !== undefined && typeof plan.marketplace.offersHealthPlan !== "boolean") {
      throw new Error("marketplace.offersHealthPlan must be boolean");
    }
  }
  if (plan.id !== undefined && !nonempty(plan.id)) throw new Error("plan.id must be a nonempty string");
  if (plan.cobraSubjectOn !== undefined) date(plan.cobraSubjectOn, "cobraSubjectOn");
  if (plan.chipDistribution !== undefined && !["required-states", "all-employees"].includes(plan.chipDistribution)) {
    throw new Error("chipDistribution must be required-states or all-employees");
  }
  for (const field of ["chipDate", "chipSourcesVerifiedOn", "medicareCoverageOn", "whcraDate"]) {
    if (annual[field] !== undefined) date(annual[field], field);
  }
  if (annual.medicareYear !== undefined &&
      (!Number.isInteger(annual.medicareYear) || annual.medicareYear < 2011 || annual.medicareYear > 9999)) {
    throw new Error("medicareYear must be a four-digit year, 2011 or later");
  }
  if (plan.medicalCareStates !== undefined &&
      (!Array.isArray(plan.medicalCareStates) || plan.medicalCareStates.some((state) => !states.has(state)))) {
    throw new Error("medicalCareStates must be an array of state codes");
  }
  for (const field of ["whcraApplies", "hipaaSpecialEnrollmentApplies", "marketplaceNoticeApplies", "cobraApplies",
    "cobraEmployerIsAdministrator", "cobraStartsAtCoverageLoss", "sbcApplies"]) {
    if (plan[field] !== undefined && typeof plan[field] !== "boolean") throw new Error(`${field} must be boolean`);
  }
  const options = new Map();
  if (plan.drugOptions !== undefined && !Array.isArray(plan.drugOptions)) throw new Error("drugOptions must be an array");
  for (const option of plan.drugOptions ?? []) {
    if (!option || typeof option.id !== "string" || !option.id.trim() || options.has(option.id) || !drugStatuses.has(option.status)) {
      throw new Error("Drug options require unique IDs and a supported status");
    }
    keys(option, ["id", "name", "status", "effectiveOn", "endsOn", "enrollmentImpact", "reinstatement"], "drug option");
    if (option.effectiveOn !== undefined) date(option.effectiveOn, "drug option effectiveOn");
    if (option.endsOn !== undefined) date(option.endsOn, "drug option endsOn");
    if (option.effectiveOn && option.endsOn && option.endsOn <= option.effectiveOn) throw new Error("Drug option end must follow its effective date");
    options.set(option.id, option);
  }
  if (plan.benefitOptions !== undefined && !Array.isArray(plan.benefitOptions)) throw new Error("benefitOptions must be an array");
  const benefitIds = new Set();
  for (const option of plan.benefitOptions ?? []) {
    if (!option || !nonempty(option.id) || benefitIds.has(option.id)) throw new Error("Benefit options require distinct IDs");
    keys(option, ["id", "sbcRef", "changeNoticeRef", "stateContinuation"], "benefit option");
    if (option.stateContinuation !== undefined) validateStateContinuation(option.stateContinuation);
    for (const field of ["sbcRef", "changeNoticeRef"]) {
      if (option[field] !== undefined && !nonempty(option[field])) throw new Error(`${field} must be a nonempty reference`);
    }
    benefitIds.add(option.id);
  }
  const ids = new Set();
  for (const person of input.people) {
    if (!person || typeof person !== "object") throw new Error("Each person must be an object");
    keys(person, ["id", "name", "age", "zip", "state", "role", "participant", "partDEligible", "partDEligibleOn",
      "drugOptionIds", "events", "householdId", "deliveryAddressId"], "person");
    const { id, age, zip, role } = person;
    if (person.partDEligibleOn !== undefined) date(person.partDEligibleOn, "partDEligibleOn");
    for (const field of ["name", "householdId", "deliveryAddressId"]) {
      if (person[field] !== undefined && !nonempty(person[field])) throw new Error(`${id} ${field} must be a nonempty string`);
    }
    if (typeof id !== "string" || !id.trim() || ids.has(id)) throw new Error("People require unique IDs");
    ids.add(id);
    if (age !== undefined && (!Number.isInteger(age) || age < 0)) throw new Error(`Invalid age for ${id}`);
    if (zip !== undefined && (typeof zip !== "string" || !/^\d{5}(?:-\d{4})?$/.test(zip))) {
      throw new Error(`ZIP for ${id} must be a ZIP or ZIP+4 string`);
    }
    if (role !== undefined && !roles.has(role)) throw new Error(`Invalid role for ${id}`);
    for (const key of ["partDEligible", "participant"]) {
      if (person[key] !== undefined && typeof person[key] !== "boolean") throw new Error(`${key} for ${id} must be boolean`);
    }
    if (person.events !== undefined && !Array.isArray(person.events)) throw new Error(`events for ${id} must be an array`);
    const eventKeys = new Set();
    for (const event of person.events ?? []) {
      if (!event || (!medicareEvents.has(event.type) && !Object.hasOwn(operationalEvents, event.type) &&
          !Object.hasOwn(stateContinuationEvents, event.type) &&
          !["first-enrollment-offer", "health-enrollment", "drug-coverage-end"].includes(event.type))) {
        throw new Error(`Unknown event for ${id}: ${event?.type}`);
      }
      if (event.previousCoverageCreditable !== undefined &&
          (event.type !== "drug-status-change" || typeof event.previousCoverageCreditable !== "boolean")) {
        throw new Error("previousCoverageCreditable must be boolean on a drug-status-change event");
      }
      date(event.date, `${id} ${event.type}`);
      const eventKey = JSON.stringify(event.id ? ["id", event.id] : [event.type, event.date]);
      if (eventKeys.has(eventKey)) throw new Error(`Duplicate event for ${id}. Supply distinct IDs for separate events on the same day.`);
      eventKeys.add(eventKey);
      const medicare = medicareEvents.has(event.type) || event.type === "drug-coverage-end";
      const sbc = event.type.startsWith("sbc-");
      const continuation = Object.hasOwn(stateContinuationEvents, event.type);
      keys(event, ["type", "date", "id", ...(operationalEvents[event.type] ?? []),
        ...(medicare ? ["drugOptionIds", "partDEligible", "previousCoverageCreditable", ...(event.type === "part-d-request" ? ["coverageOn"] : [])] : []),
        ...(sbc ? ["benefitOptionIds"] : []), ...(continuation ? stateContinuationEvents[event.type] : []),
        ...(event.type.startsWith("cobra-") && !continuation ? ["details"] : [])], `${id} event`);
      for (const key of ["partDEligible", "employerReported", "carrierRenewalPending", "eligibleForStateContinuation", "stateContinuationElected"]) {
        if (event[key] !== undefined && typeof event[key] !== "boolean") throw new Error(`${id} event ${key} must be boolean`);
      }
      for (const key of ["electionDueOn", "qualifyingEventOn", "coverageLossOn", "terminationOn", "carrierIssuedOn", "carrierConfirmedOn", "coverageOn", "noticeReceivedOn", "terminationCommunicatedOn"]) {
        if (event[key] !== undefined) date(event[key], `${id} event ${key}`);
      }
      if (event.lossReason !== undefined && !["employment-termination", "reduction-in-hours", "other"].includes(event.lossReason)) {
        throw new Error(`${id} event lossReason is invalid`);
      }
      if (event.employmentState !== undefined && !states.has(event.employmentState)) {
        throw new Error(`${id} event employmentState must be a state code`);
      }
      if (event.benefitCancellations !== undefined) validateBenefitCancellations(event.benefitCancellations);
      if (event.workingWeekdays !== undefined && (!Array.isArray(event.workingWeekdays) || !event.workingWeekdays.length ||
          new Set(event.workingWeekdays).size !== event.workingWeekdays.length ||
          event.workingWeekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6))) {
        throw new Error(`${id} event workingWeekdays must contain distinct weekday numbers from 0 to 6`);
      }
      if (event.monthlyContribution !== undefined) validateMonthlyContribution(event.monthlyContribution);
      if (event.familyEvent !== undefined && !["severance", "death", "retirement"].includes(event.familyEvent)) {
        throw new Error(`${id} event familyEvent is invalid`);
      }
      if (event.type === "state-continuation-election" && event.date > input.asOf) {
        throw new Error(`${id} state continuation election date is after asOf`);
      }
      if (event.noticeReceivedOn > input.asOf) throw new Error(`${id} event noticeReceivedOn is after asOf`);
      if (event.id !== undefined && !nonempty(event.id)) throw new Error(`${id} event ID must be a nonempty string`);
      if (event.benefitOptionIds !== undefined &&
        (!Array.isArray(event.benefitOptionIds) || new Set(event.benefitOptionIds).size !== event.benefitOptionIds.length ||
          event.benefitOptionIds.some((optionId) => !benefitIds.has(optionId)))) {
        throw new Error(`${id} event benefitOptionIds must contain distinct configured options`);
      }
    }
    for (const subject of [person, ...(person.events ?? [])]) {
      if (subject.drugOptionIds !== undefined &&
          (!Array.isArray(subject.drugOptionIds) ||
          new Set(subject.drugOptionIds).size !== subject.drugOptionIds.length ||
          subject.drugOptionIds.some((optionId) => !options.has(optionId)))) {
        throw new Error(`drugOptionIds for ${id} must contain distinct, configured option IDs`);
      }
    }
  }
  return options;
}

function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function keys(value, allowed, field) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`Unknown ${field} field: ${key}`);
  }
}

function validateBenefitCancellations(benefits) {
  if (!Array.isArray(benefits)) throw new Error("benefitCancellations must be an array");
  for (const benefit of benefits) {
    if (!benefit || !nonempty(benefit.name)) throw new Error("A cancelled benefit requires a name");
    keys(benefit, ["name", "endsOn"], "cancelled benefit");
    date(benefit.endsOn, "benefit cancellation date");
  }
}

function validateMonthlyContribution(amount) {
  if (!Number.isFinite(amount) || amount < 0 || Number(amount.toFixed(2)) !== amount) {
    throw new Error("monthlyContribution must be a nonnegative dollar amount with at most two decimal places");
  }
}

function validateStateContinuation(coverage) {
  if (!coverage || typeof coverage !== "object" || Array.isArray(coverage)) {
    throw new Error("stateContinuation must be an object");
  }
  keys(coverage, ["funding", "policyState", "regime", "noticeSender"], "stateContinuation");
  if (coverage.funding !== undefined && !["fully-insured", "self-funded-erisa"].includes(coverage.funding)) {
    throw new Error("stateContinuation funding must be fully-insured or self-funded-erisa");
  }
  if (coverage.policyState !== undefined && !states.has(coverage.policyState)) {
    throw new Error("stateContinuation policyState must be a state code");
  }
  if (coverage.regime !== undefined && (!Object.hasOwn(continuationRegimes, coverage.regime) ||
      continuationRegimes[coverage.regime] !== coverage.policyState || coverage.funding !== "fully-insured")) {
    throw new Error("stateContinuation regime must match the governing state of a fully insured option");
  }
  if (coverage.noticeSender !== undefined && !["carrier", "employer", "policyholder", "administrator"].includes(coverage.noticeSender)) {
    throw new Error("stateContinuation noticeSender is invalid");
  }
}

function evaluateChip(person, residence, plan, annual, asOf, entry) {
  if (person.role && person.role !== "employee") return;
  const dueOn = annual.chipDate;
  const verified = annual.chipSourcesVerifiedOn;
  if (dueOn < chip.asOf || !verified || verified < chip.asOf || verified > dueOn || verified > asOf ||
      verified < shiftDate(dueOn, -366)) {
    entry("review", "employer-chip", dueOn, "Verify the DOL model and state list in effect for this distribution date.");
    return;
  }
  if (!person.role) {
    entry("review", "employer-chip", dueOn, "Confirm this person is an employee.");
    return;
  }
  if (plan.chipDistribution === "all-employees") {
    entry("required", "employer-chip", dueOn, "Employer elected to furnish the national notice to all employees.",
      { basis: "employer-policy" });
    return;
  }
  if (plan.medicalCareStates && !plan.medicalCareStates.some((state) => chip.states.includes(state))) return;
  if (residence.zipConflict) {
    entry("review", "employer-chip", dueOn, "Confirm the employee’s residence. The supplied state and ZIP point to different states.");
    return;
  }
  if (residence.source === "residence" && !chip.states.includes(residence.state)) return;
  if (!plan.medicalCareStates) entry("review", "employer-chip", dueOn, "Confirm the plan provides medical care in a premium-assistance state.");
  if (!chip.states.includes(residence.state)) {
    entry("review", "employer-chip", dueOn, "Confirm the employee’s state of residence before excluding them.");
  } else if (plan.medicalCareStates) {
    entry("required", "employer-chip", dueOn, "Employee’s confirmed or inferred residence is listed in the DOL premium-assistance model.");
  }
}

function eligibleOn(person, day, event) {
  if (event?.partDEligible !== undefined) return event.partDEligible;
  if (event?.type === "part-d-initial-enrollment") return true;
  if (person.partDEligibleOn && day >= person.partDEligibleOn) return true;
  return person.partDEligible;
}

function evaluateMedicare(person, optionIds, options, entry, dueOn, coverageOn, event) {
  const eligible = eligibleOn(person, coverageOn, event);
  if (eligible === false || (optionIds?.length === 0 && !event)) return;
  if (eligible === undefined) {
    const reason = person.age >= 65
      ? "Confirm Part D eligibility. Age 65 or older is a screening indicator."
      : "Confirm Part D eligibility, which can begin before age 65.";
    entry("review", "medicare-part-d", dueOn, reason);
  }
  if (!optionIds?.length) {
    entry("review", "medicare-part-d", dueOn, "Identify the drug coverage involved, including coverage the person is seeking.");
    return;
  }
  for (const optionId of optionIds) {
    const option = options.get(optionId);
    if (option.status === "unknown" || option.effectiveOn > coverageOn || option.endsOn <= coverageOn) {
      entry("review", "medicare-part-d", dueOn, "Confirm the drug option’s creditable status for the coverage period.", { optionId, coverageOn });
    } else if (eligible) {
      const id = option.status === "creditable" ? "medicare-part-d-creditable" : "medicare-part-d-noncreditable";
      entry("required", id, dueOn, "Part D–eligible individual enrolled in or seeking the listed drug coverage.",
        { optionId, coverageOn, previousCoverageCreditable: option.status === "non-creditable" && event?.previousCoverageCreditable || undefined });
    }
  }
}

function readDeliveryHistory(input) {
  const records = new Map();
  if (input.deliveryHistory === undefined) return records;
  if (!Array.isArray(input.deliveryHistory) || !input.plan?.id) throw new Error("Delivery history requires an array and plan.id");
  for (const record of input.deliveryHistory) {
    if (!record || !nonempty(record.obligationId) || !nonempty(record.evidenceRef) ||
        records.has(record.obligationId)) throw new Error("Delivery records require a distinct obligationId and evidenceRef");
    keys(record, ["obligationId", "deliveredOn", "evidenceRef"], "delivery record");
    date(record.deliveredOn, "deliveredOn");
    if (record.deliveredOn > input.asOf) throw new Error("deliveredOn cannot be after asOf");
    records.set(record.obligationId, record);
  }
  return records;
}

function deliveryGroups(people) {
  const groups = new Map();
  for (const person of people) {
    for (const item of person.notices) {
      if (item.status !== "pending") continue;
      // Only propose joint Part D deliveries for like notices at the same verified address.
      const groupable = item.id.startsWith("medicare-part-d-") && person.householdId && person.deliveryAddressId;
      const key = JSON.stringify(groupable ?
        [person.householdId, person.deliveryAddressId, item.id, item.trigger, item.optionId, item.coverageOn, item.dueOn, item.previousCoverageCreditable] :
        [item.obligationId]);
      if (!groups.has(key)) groups.set(key, { deliveryAddressId: person.deliveryAddressId ?? null, recipients: [] });
      groups.get(key).recipients.push({ personId: person.personId, obligationId: item.obligationId });
    }
  }
  return [...groups.values()];
}

export function generateNoticePlan(input) {
  const options = validate(input);
  const history = readDeliveryHistory(input);
  const { annual = {}, plan = {} } = input;
  const people = input.people.map((person) => {
    const residence = stateOf(person);
    const notices = [];
    const review = [];
    const seen = new Set();
    const add = (trigger, dateBasis, event = {}) => (disposition, id, dueOn, reason, context = {}) => {
      const item = { id, path: noticeCatalog[id] ?? null, trigger, dueOn, dateBasis, reason, ...context };
      if (event.type) item.eventOn = event.date;
      if (event.id) item.eventId = event.id;
      const identity = [plan.id ?? null, person.id, id, trigger, event.id ?? event.date ?? dueOn, item.optionId,
        item.coverageOn, item.documentRef, item.previousCoverageCreditable];
      const obligationId = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
      if (disposition === "review") {
        review.push(item);
        return;
      }
      if (!seen.has(obligationId)) {
        seen.add(obligationId);
        const delivery = history.get(obligationId);
        item.obligationId = obligationId;
        item.status = delivery ? "delivered" : disposition === "manual" ? "manual" : "pending";
        if (delivery) {
          const hasDeadline = dueOn && (dateBasis.includes("deadline") || dateBasis === "at-hire");
          item.delivery = { ...delivery, onTime: hasDeadline
            ? delivery.deliveredOn <= dueOn && (!item.noticeWindowOpensOn || delivery.deliveredOn >= item.noticeWindowOpensOn)
            : null };
        }
        notices.push(item);
      }
    };
    if (annual.chipDate) evaluateChip(person, residence, plan, annual, input.asOf, add("annual", "distribution-target"));
    if (annual.whcraDate && plan.whcraApplies !== false && person.participant !== false) {
      const confirmed = plan.whcraApplies && person.participant;
      add("annual", "distribution-target")(confirmed ? "required" : "review", "whcra-annual", annual.whcraDate,
        confirmed ? "Participant is enrolled in coverage subject to WHCRA." : "Confirm WHCRA applicability and participant status.");
    }
    if (annual.medicareYear && (plan.drugOptions === undefined || options.size > 0)) {
      const deadline = `${annual.medicareYear}-10-14`;
      evaluateMedicare(person, person.drugOptionIds, options, add("annual", "deadline"), deadline, annual.medicareCoverageOn ?? deadline);
    }
    for (const event of person.events ?? []) {
      if (medicareEvents.has(event.type)) {
        const advance = ["part-d-initial-enrollment", "drug-enrollment"].includes(event.type);
        const dateBasis = event.type === "part-d-request" ? "request-date" : "deadline";
        evaluateMedicare(person, event.drugOptionIds ?? person.drugOptionIds, options, add(event.type, dateBasis, event),
          advance ? shiftDate(event.date, -1) : event.date, event.coverageOn ?? event.date, event);
      }
      if (event.type === "drug-coverage-end") {
        const eligible = eligibleOn(person, event.date, event);
        if (eligible !== false) add(event.type, "deadline", event)(eligible ? "manual" : "review", "medicare-part-d-termination",
          event.date, eligible ? "Furnish a disclosure explaining the end of employer drug coverage."
            : "Confirm Part D eligibility to arrange an employer drug coverage termination disclosure.");
      }
      if (event.type === "first-enrollment-offer" && plan.hipaaSpecialEnrollmentApplies !== false && (!person.role || person.role === "employee")) {
        const confirmed = plan.hipaaSpecialEnrollmentApplies && person.role === "employee";
        add(event.type, "deadline", event)(confirmed ? "required" : "review", "hipaa-special-enrollment", event.date,
          confirmed ? "First opportunity for the employee to enroll." : "Confirm plan applicability and employee status.");
      }
      if (event.type === "health-enrollment" && plan.whcraApplies !== false) {
        add(event.type, "deadline", event)(plan.whcraApplies ? "required" : "review", "whcra-enrollment", event.date,
          plan.whcraApplies ? "Enrollment in coverage subject to WHCRA." : "Confirm WHCRA applicability.");
      }
    }
    const record = (event, disposition, id, dueOn, dateBasis, reason, context) =>
      add(event.type, dateBasis, event)(disposition, id, dueOn, reason, context);
    evaluateOperationalEvents(input, person, record);
    for (const event of person.events ?? []) {
      if (Object.hasOwn(stateContinuationEvents, event.type)) evaluateStateContinuation(input, person, event, record);
    }
    return { personId: person.id, residence, householdId: person.householdId, deliveryAddressId: person.deliveryAddressId, notices, review };
  });
  const evaluatedCycles = Object.keys(annual).filter((key) => ["chipDate", "whcraDate", "medicareYear"].includes(key));
  return { asOf: input.asOf, chipModelAsOf: chip.asOf, evaluatedCycles, people, deliveryGroups: deliveryGroups(people) };
}

export async function renderNoticePlan(input) {
  const result = generateNoticePlan(input);
  const options = new Map((input.plan?.drugOptions ?? []).map((option) => [option.id, option]));
  const sourcePeople = new Map(input.people.map((person) => [person.id, person]));
  for (const person of result.people) {
    const recipient = sourcePeople.get(person.personId);
    for (const item of person.notices) {
      if (item.status !== "pending" || item.documentRef || !item.path) continue;
      const event = recipient.events?.find(({ id, type, date }) => id === item.eventId && type === item.trigger && date === item.eventOn);
      try {
        item.markdown = await renderNotice(item.id, {
          plan: input.plan,
          drugOption: options.get(item.optionId),
          recipient,
          event,
          notice: { date: input.documentDate ?? input.asOf, coverageOn: item.coverageOn, previousCoverageCreditable: item.previousCoverageCreditable },
        });
      } catch (error) {
        item.status = "manual";
        item.renderError = error.message;
      }
    }
  }
  result.deliveryGroups = deliveryGroups(result.people);
  return result;
}

async function main([command, first, second]) {
  if (command === "render" && first && second) {
    process.stdout.write(await renderNotice(first, await readJson(second)));
    return;
  }
  if (command === "screen" && first && (second === undefined || second === "--render")) {
    const input = await readJson(first);
    const result = second === "--render" ? await renderNoticePlan(input) : generateNoticePlan(input);
    if (result.people.some((person) => person.notices.some((item) => item.renderError))) process.exitCode = 1;
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  throw new Error("Usage: notice-engine.mjs screen <input.json> [--render] | render <id-or-path> <values.json>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
