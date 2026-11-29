// SPDX-License-Identifier: CC0-1.0

const calendarDay = 86_400_000;

export function shiftDate(value, days) {
  return new Date(+new Date(`${value}T00:00:00Z`) + days * calendarDay).toISOString().slice(0, 10);
}

export function addBusinessDays(start, days, closedDates, workingWeekdays = [1, 2, 3, 4, 5]) {
  let result = start;
  for (let count = 0; count < days;) {
    result = shiftDate(result, 1);
    const weekDay = new Date(`${result}T00:00:00Z`).getUTCDay();
    if (workingWeekdays.includes(weekDay) && !closedDates.has(result)) count++;
  }
  return result;
}

export const operationalEvents = {
  hire: [],
  "employment-termination": ["employmentState", "benefitCancellations", "workingWeekdays"],
  "cobra-coverage-start": ["electionDueOn"],
  "cobra-election": ["qualifyingEventOn", "coverageLossOn", "employerReported"],
  "cobra-unavailability": ["qualifyingEventOn", "coverageLossOn", "employerReported"],
  "cobra-early-termination": ["terminationOn"],
  "sbc-application": [],
  "sbc-coverage-change": [],
  "sbc-special-enrollment": [],
  "sbc-renewal-application": [],
  "sbc-renewal-automatic": ["carrierRenewalPending", "carrierIssuedOn", "carrierConfirmedOn"],
  "sbc-request": [],
  "sbc-material-change": [],
};

function employmentTermination(event, person, closedDates, record) {
  if ((event.employmentState && event.employmentState !== "NY") || (person.role && person.role !== "employee")) return;
  const id = "ny-employment-termination";
  const context = {
    jurisdiction: event.employmentState, responsibleParty: "employer",
    citation: "N.Y. Labor Law § 195(6)", source: "https://www.nysenate.gov/legislation/laws/LAB/195",
  };
  const dueOn = event.employmentState === "NY" && closedDates
    ? addBusinessDays(event.date, 5, closedDates, event.workingWeekdays) : null;
  const missing = [
    !event.employmentState && "the employment jurisdiction",
    !person.role && "the employee’s role",
    !closedDates && "the applicable working-day calendar",
    !event.benefitCancellations && "the benefits ending and their exact cancellation dates",
  ].filter(Boolean);
  record(event, missing.length ? "review" : "required", id, dueOn, "working-day-deadline",
    missing.length ? `Confirm ${missing.join(", ")}.`
      : "Give the terminated employee the exact employment termination and benefit cancellation dates in writing.", context);
}

function cobraElectionDeadline(event, plan) {
  if (event.employerReported === false || plan.cobraEmployerIsAdministrator === false) return shiftDate(event.date, 14);
  if (event.employerReported === undefined) return null;
  if (plan.cobraEmployerIsAdministrator === undefined || plan.cobraStartsAtCoverageLoss === undefined) return null;
  const start = plan.cobraStartsAtCoverageLoss ? event.coverageLossOn : event.qualifyingEventOn;
  return start ? shiftDate(start, 44) : null;
}

function sbcDeadline(event, closedDates) {
  function sevenBusinessDays(start) {
    if (!closedDates) return [null, "business-day-deadline"];
    return [addBusinessDays(start, 7, closedDates), "as-soon-as-practicable-with-deadline"];
  }
  switch (event.type) {
    case "sbc-renewal-automatic": {
      const normal = shiftDate(event.date, -30);
      if (!event.carrierRenewalPending) return [normal, "deadline"];
      const carrierDate = [event.carrierIssuedOn, event.carrierConfirmedOn].filter(Boolean).sort()[0];
      if (!carrierDate) return [null, "awaiting-carrier"];
      return carrierDate <= normal ? [normal, "deadline"] : sevenBusinessDays(carrierDate);
    }
    case "sbc-request": return sevenBusinessDays(event.date);
    case "sbc-special-enrollment": return [shiftDate(event.date, 90), "deadline"];
    case "sbc-material-change": return [shiftDate(event.date, -60), "deadline"];
    default: return [event.date, "deadline"];
  }
}

export function evaluateOperationalEvents(input, person, record) {
  const { plan = {} } = input;
  const closedDates = input.businessClosedDates && new Set(input.businessClosedDates);
  const events = person.events ?? [];
  for (const event of events) {
    const { type, date } = event;
    if (!Object.hasOwn(operationalEvents, type)) continue;
    if (type === "employment-termination") {
      employmentTermination(event, person, closedDates, record);
    } else if (type === "hire") {
      if (plan.marketplaceNoticeApplies === false || (person.role && person.role !== "employee")) continue;
      const confirmed = plan.marketplaceNoticeApplies === true && person.role === "employee" &&
        typeof plan.marketplace?.offersHealthPlan === "boolean";
      const id = confirmed ? (plan.marketplace.offersHealthPlan ? "marketplace-offer" : "marketplace-no-offer") : "marketplace";
      record(event, confirmed ? "required" : "review", id, date, "at-hire",
        confirmed ? "New employee of a covered employer." : "Confirm the employee, employer applicability, and whether the employer offers coverage.");
    } else if (type.startsWith("cobra-")) {
      if (plan.cobraApplies === false) continue;
      let dueOn = null;
      let dateBasis = "deadline";
      let reason;
      const id = type === "cobra-coverage-start" ? "cobra-general" : type;
      if (type === "cobra-coverage-start") {
        const coverageStart = plan.cobraSubjectOn > date ? plan.cobraSubjectOn : date;
        const generalDue = shiftDate(coverageStart, 90);
        const ownElection = events.filter((candidate) => candidate.type === "cobra-election")
          .filter((candidate) => candidate.date >= coverageStart)
          .map((candidate) => cobraElectionDeadline(candidate, plan)).filter(Boolean).sort()[0];
        dueOn = [generalDue, event.electionDueOn, ownElection].filter(Boolean).sort()[0];
        reason = "Initial COBRA notice for a covered employee or spouse. A timely election notice to the same individual can satisfy this obligation when the earlier election deadline applies.";
      } else if (type === "cobra-early-termination") {
        dateBasis = "as-soon-as-practicable";
        reason = "The plan determined that continuation coverage will end before its maximum period.";
      } else {
        dueOn = cobraElectionDeadline(event, plan);
        reason = type === "cobra-election"
          ? "Administrator's election notice to a qualified beneficiary."
          : "Administrator's notice explaining the determination that continuation coverage is unavailable.";
      }
      if (plan.cobraApplies === undefined) {
        record(event, "review", id, dueOn, dateBasis, "Confirm whether federal COBRA applies.");
      } else if (!dueOn && type !== "cobra-early-termination") {
        record(event, "manual", id, dueOn, dateBasis, "Confirm who administers the plan and the dates needed to calculate the COBRA notice deadline.");
      } else {
        record(event, "required", id, dueOn, dateBasis, reason);
      }
    } else if (type.startsWith("sbc-")) {
      if (plan.sbcApplies === false) continue;
      const [dueOn, dateBasis] = sbcDeadline(event, closedDates);
      const id = type === "sbc-material-change" ? "sbc-material-change" : "sbc";
      if (plan.sbcApplies === undefined) {
        record(event, "review", id, dueOn, dateBasis, "Confirm whether the SBC rules apply to the coverage.");
      } else if (!event.benefitOptionIds?.length) {
        record(event, "manual", id, dueOn, dateBasis, "Identify the benefit packages and attach the completed disclosure.");
      } else {
        for (const optionId of event.benefitOptionIds) {
          const option = plan.benefitOptions?.find(({ id }) => id === optionId);
          const documentRef = type === "sbc-material-change" ? option?.changeNoticeRef : option?.sbcRef;
          record(event, documentRef && dueOn ? "required" : "manual", id, dueOn, dateBasis,
            documentRef && dueOn ? "Furnish the completed disclosure for the applicable benefit package."
              : "Complete the disclosure or establish its delivery deadline before distribution.",
            { optionId, documentRef });
        }
      }
    }
  }
}
