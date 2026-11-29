// SPDX-License-Identifier: CC0-1.0
import { addBusinessDays, shiftDate } from "./notice-events.mjs";

export const stateContinuationEvents = {
  "coverage-loss": ["benefitOptionIds", "coverageLossOn", "qualifyingEventOn", "lossReason", "eligibleForStateContinuation", "noticeReceivedOn",
    "terminationCommunicatedOn", "monthlyContribution"],
  "state-continuation-election": ["benefitOptionIds", "eligibleForStateContinuation"],
  "family-continuation": ["benefitOptionIds", "eligibleForStateContinuation", "familyEvent", "noticeReceivedOn"],
  "cobra-exhaustion": ["benefitOptionIds", "coverageLossOn", "eligibleForStateContinuation", "stateContinuationElected"],
};

const caSource = "https://www.dmhc.ca.gov/Portals/0/Docs/OLS/2025%20Knox-Keene%20Act%20and%20Title%2028%20Book/CA%20Knoxx-Keene%20Act%202025%20Edition_508r.pdf";
const nySource = "https://www.dfs.ny.gov/industry_guidance/circular_letters/cl2009_23";
const nyExtensionSource = "https://www.dfs.ny.gov/consumers/health_insurance/cobra_coverage_extension_36_Months";
const ohioSource = "https://codes.ohio.gov/ohio-revised-code/section-3923.38";
const paSource = "https://www.legis.state.pa.us/WU01/LI/LI/US/HTM/1921/0/0284.006.000..HTM";
const txFamilySource = "https://tcss.legis.texas.gov/resources/IN/htm/IN.1251.htm";
const txSource = "https://www.tdi.texas.gov/rules/2014/documents/3612c.pdf";

export const continuationRegimes = Object.freeze({
  "ca-dmhc": "CA",
  "ny-insured": "NY",
  "oh-insured": "OH",
  "pa-mini-cobra": "PA",
  "tx-insured": "TX",
});

function california(event, person, emit, sender) {
  if (event.type === "cobra-exhaustion") {
    emit("manual", "ca-cobra-extension", "Coordinate the extension disclosure in the pending federal COBRA termination notice.",
      { citation: "Cal. Health & Safety Code § 1366.29", source: caSource, responsibleParty: "carrier" });
    return;
  }
  const employmentEvent = event.lossReason === "employment-termination" || event.lossReason === "reduction-in-hours";
  if (employmentEvent && person.role === "employee") {
    emit(event.qualifyingEventOn ? "manual" : "review", "ca-cobra-employer-report",
      event.qualifyingEventOn ? "Report the employee's qualifying event to the health plan in writing."
        : "Confirm the qualifying event date to calculate the employer report deadline.",
      { citation: "Cal. Health & Safety Code § 1366.25(a)", source: caSource, responsibleParty: "employer",
        recipientType: "carrier", dueOn: event.qualifyingEventOn ? shiftDate(event.qualifyingEventOn, 30) : null,
        dateBasis: "deadline" });
  }
  emit(event.noticeReceivedOn ? "manual" : "review", "ca-cobra-election",
    event.noticeReceivedOn ? "Obtain the election packet and confirm it was furnished to the qualified beneficiary."
      : "Confirm when the responsible sender received notice of the qualifying event.",
    { citation: "Cal. Health & Safety Code § 1366.25(e)", source: caSource, responsibleParty: sender ?? "carrier",
      dueOn: event.noticeReceivedOn ? shiftDate(event.noticeReceivedOn, 14) : null, dateBasis: "deadline" });
}

function newYork(event, emit, sender) {
  const initial = event.type === "coverage-loss";
  emit("manual", initial ? "ny-continuation-election" : "ny-continuation-extension",
    initial ? "Furnish the continuation rights and election instructions. Coordinate with the federal COBRA packet if applicable."
      : "Coordinate the state extension offer and election instructions with the policyholder and insurer.",
    { citation: "N.Y. Ins. Law §§ 3221(m), 4304(k), 4305(e); DFS Circular Letter No. 23 (2009)", source: initial ? nySource : nyExtensionSource,
      responsibleParty: sender ?? "policyholder", dateBasis: "upon-event" });
}

function texas(input, event, emit, sender) {
  const initial = event.type === "coverage-loss";
  const id = initial ? "tx-continuation-election" : "tx-continuation-extension";
  const context = {
    citation: initial ? "28 TAC § 21.5311(a)–(c), (e)" : "28 TAC § 21.5311(d)",
    source: txSource, responsibleParty: initial ? sender ?? "carrier" : "carrier",
  };
  if (!initial && event.stateContinuationElected !== false) {
    if (event.stateContinuationElected === undefined) {
      emit("review", id, "Confirm whether the beneficiary elected only federal COBRA.", context);
    }
    return;
  }
  if (initial && !["employment-termination", "reduction-in-hours"].includes(event.lossReason)) {
    emit("review", id, "Confirm the loss reason and check special state notice rules for affected family members.", context);
    return;
  }
  const windowEnd = shiftDate(event.coverageLossOn, -30);
  if (event.date > windowEnd) {
    const closedDates = input.businessClosedDates && new Set(input.businessClosedDates);
    emit(closedDates ? "manual" : "review", id,
      closedDates ? "Coordinate the carrier packet within five business days from when the responsible party first became aware."
        : "Supply the applicable nonbusiness dates to calculate the five-business-day deadline.",
      { ...context, dueOn: closedDates ? addBusinessDays(event.date, 5, closedDates) : null, dateBasis: "business-day-deadline" });
    return;
  }
  emit("manual", id, initial ? "Coordinate delivery in the state's presumed-timely window."
    : "Coordinate delivery in the state's pre-exhaustion notice window.",
  { ...context, noticeWindowOpensOn: shiftDate(event.coverageLossOn, -60), dueOn: windowEnd,
    dateBasis: initial ? "presumed-timely-window" : "notice-window-deadline" });
}

function ohio(event, person, emit) {
  const id = "oh-continuation-election";
  const context = {
    citation: "Ohio Rev. Code § 3923.38(C)(2)", source: ohioSource, responsibleParty: "employer",
    dueOn: event.terminationCommunicatedOn ?? null, dateBasis: "termination-communication-deadline",
  };
  if (person.role && person.role !== "employee") return;
  if (event.lossReason && event.lossReason !== "employment-termination") return;
  if (!person.role || !event.lossReason || !event.terminationCommunicatedOn || event.monthlyContribution === undefined || !event.coverageLossOn) {
    emit("review", id, "Confirm the eligible employee, the termination communication date, the coverage end date, and the monthly contribution.", context);
    return;
  }
  emit("required", id, "Give the employee continuation rights and the monthly contribution when communicating the termination.", context);
}

function pennsylvania(event, emit) {
  emit("manual", "pa-continuation-election-to-insurer",
    "The plan administrator or its designee reports the confirmed continuation election to the insurer.",
    { citation: "Pennsylvania Insurance Company Law § 635.4(a)(6)(iv)", source: paSource,
      responsibleParty: "administrator", recipientType: "carrier", dueOn: shiftDate(event.date, 14), dateBasis: "deadline" });
}

function texasFamily(event, person, emit) {
  if (person.role && !["spouse", "dependent"].includes(person.role)) return;
  const severance = event.familyEvent === "severance";
  const context = {
    citation: severance ? "Tex. Ins. Code § 1251.308(b), (d)" : "Tex. Ins. Code § 1251.308(c), (d)",
    source: txFamilySource, responsibleParty: "policyholder",
    dueOn: event.noticeReceivedOn ?? null, dateBasis: "immediate-on-receipt",
    dependentElectionDueOn: shiftDate(event.date, 60),
  };
  if (!person.role || !event.familyEvent || !event.noticeReceivedOn) {
    emit("review", "tx-family-continuation", "Confirm the affected dependent, the family event type, and when the policyholder received notice.", context);
    return;
  }
  emit("manual", "tx-family-continuation", severance
    ? "Immediately give the affected dependent written notice of the continuation option."
    : "Immediately give the dependent written notice of the continuation option with the premium and necessary enrollment forms.", context);
}

function supportsEvent(regime, type) {
  switch (regime) {
    case "oh-insured": return type === "coverage-loss";
    case "pa-mini-cobra": return type === "state-continuation-election";
    case "tx-insured": return type !== "state-continuation-election";
    default: return type === "coverage-loss" || type === "cobra-exhaustion";
  }
}

export function evaluateStateContinuation(input, person, event, record) {
  for (const optionId of event.benefitOptionIds?.length ? event.benefitOptionIds : [undefined]) {
    const coverage = input.plan?.benefitOptions?.find(({ id }) => id === optionId)?.stateContinuation;
    const jurisdiction = coverage?.policyState ?? null;
    const emit = (status, id, reason, { dueOn = null, dateBasis = "unresolved", ...context } = {}) =>
      record(event, status, id, dueOn, dateBasis, reason, { jurisdiction, optionId, coverageLossOn: event.coverageLossOn, ...context });
    if (!optionId || !coverage?.funding) {
      emit("review", "state-continuation", "Identify the affected medical benefit option and confirm its funding.");
      continue;
    }
    if (coverage.funding === "self-funded-erisa") continue;
    if (!coverage.regime) {
      emit("review", "state-continuation", jurisdiction
        ? `Confirm and review the continuation rules for this ${jurisdiction} policy. No supported regime is configured.`
        : "Confirm which state's insurance law governs this policy.");
      continue;
    }
    if (event.eligibleForStateContinuation === false) continue;
    if (!supportsEvent(coverage.regime, event.type)) {
      emit("review", "state-continuation", "Review the state continuation requirements for this policy and event.");
      continue;
    }
    if (!event.eligibleForStateContinuation) {
      emit("review", "state-continuation", "Confirm the person's state continuation eligibility.");
      continue;
    }
    if (event.type === "state-continuation-election") {
      pennsylvania(event, emit);
      continue;
    }
    if (event.type === "family-continuation") {
      texasFamily(event, person, emit);
      continue;
    }
    if (coverage.regime === "oh-insured") {
      ohio(event, person, emit);
      continue;
    }
    if (!event.coverageLossOn) {
      emit("review", "state-continuation", "Confirm the actual or scheduled coverage loss date.");
      continue;
    }
    switch (coverage.regime) {
      case "ca-dmhc": california(event, person, emit, coverage.noticeSender); break;
      case "ny-insured": newYork(event, emit, coverage.noticeSender); break;
      case "tx-insured": texas(input, event, emit, coverage.noticeSender); break;
    }
  }
}
