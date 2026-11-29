// SPDX-License-Identifier: CC0-1.0
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { generateNoticePlan, noticeCatalog, renderNotice, renderNoticePlan, resolveNotice } from "./notice-engine.mjs";

const sample = JSON.parse(await readFile(new URL("sample-population.json", import.meta.url)));
const ids = (person) => person.notices.map((item) => item.id);

test("routes the sample roster by residence, eligibility, and drug option", () => {
  const { people: [waived, dependent, retiree, enrolled, uncertain] } = generateNoticePlan(sample);
  assert.deepEqual(ids(waived), ["employer-chip", "hipaa-special-enrollment"]);
  assert.deepEqual(ids(dependent), ["medicare-part-d-creditable"]);
  assert.equal(dependent.notices[0].dueOn, "2026-10-14");
  assert.deepEqual(ids(retiree), ["whcra-annual", "medicare-part-d-noncreditable", "medicare-part-d-noncreditable"]);
  assert.deepEqual(retiree.residence, { state: "NY", source: "census-zcta" });
  assert.equal(retiree.notices[2].dueOn, "2026-10-01");
  assert.deepEqual(ids(enrolled), ["whcra-annual", "whcra-enrollment"]);
  assert.deepEqual(ids(uncertain), []);
  assert.deepEqual(uncertain.residence, { state: null, source: "ambiguous-zip", candidates: ["AL", "GA"] });
  assert.deepEqual(uncertain.review.map((item) => item.id), ["employer-chip", "medicare-part-d"]);
});

test("uses known residence and the plan's footprint for CHIP rather than enrollment", () => {
  const input = {
    asOf: "2026-09-01",
    annual: { chipDate: "2026-09-15", chipSourcesVerifiedOn: "2026-09-01" },
    plan: { medicalCareStates: ["NJ"] },
    people: [
      { id: "employee", role: "employee", age: 20, zip: "30165", state: "AL", participant: false },
      { id: "non-program-state", role: "employee", zip: "43215", state: "OH" },
      { id: "unknown", role: "employee", zip: "00000" },
      { id: "leading-zero", role: "employee", zip: "02108" },
    ],
  };
  const { people } = generateNoticePlan(input);
  assert.deepEqual(ids(people[0]), ["employer-chip"]);
  assert.deepEqual(ids(people[1]), []);
  assert.equal(people[2].review[0].id, "employer-chip");
  assert.deepEqual(ids(people[3]), ["employer-chip"]);
  assert.ok(generateNoticePlan({ ...input, plan: { medicalCareStates: ["OH"] } }).people.every((p) => p.notices.length === 0));
});

test("age-only records preserve unknown Part D eligibility and options", () => {
  const { people } = generateNoticePlan({
    asOf: sample.asOf,
    annual: { medicareYear: 2026 },
    people: [{ id: "under-65", age: 59 }, { id: "over-65", age: 72 }],
  });
  assert.ok(people.every((p) => p.notices.length === 0 && p.review.length === 2));
  assert.match(people[0].review[0].reason, /before age 65/);
  assert.match(people[1].review[0].reason, /screening indicator/);
});

test("handles advance deadlines, requests, opt-out, and unknown drug status", () => {
  const first = { id: "eligible", partDEligible: true, drugOptionIds: ["standard-2026"] };
  const input = {
    asOf: "2028-02-20",
    plan: { drugOptions: [...sample.plan.drugOptions, { id: "unverified", status: "unknown" }] },
    people: [
      { ...first, events: [
        { type: "drug-enrollment", date: "2028-03-01" },
        { type: "part-d-initial-enrollment", date: "2028-03-01", drugOptionIds: ["basic-2026"] },
        { type: "part-d-request", date: "2028-03-02" },
        { type: "drug-status-change", date: "2028-03-03", drugOptionIds: ["unverified"] },
        { type: "drug-coverage-end", date: "2028-03-04" },
      ] },
      { ...first, id: "ineligible", partDEligible: false, events: [{ type: "drug-enrollment", date: "2028-03-01" }] },
    ],
  };
  const { people: [recipient, ineligible] } = generateNoticePlan(input);
  assert.deepEqual(recipient.notices.slice(0, 3).map((item) => [item.trigger, item.dueOn, item.optionId]), [
    ["drug-enrollment", "2028-02-29", "standard-2026"],
    ["part-d-initial-enrollment", "2028-02-29", "basic-2026"],
    ["part-d-request", "2028-03-02", "standard-2026"],
  ]);
  assert.equal(recipient.notices[2].dateBasis, "request-date");
  assert.equal(recipient.review[0].optionId, "unverified");
  assert.equal(recipient.notices[3].status, "manual");
  assert.equal(recipient.notices[3].id, "medicare-part-d-termination");
  assert.deepEqual(ids(ineligible), []);
});

test("resolves registered templates and renders the whole model with plan data", async () => {
  for (const [id, path] of Object.entries(noticeCatalog)) {
    assert.deepEqual(resolveNotice(path), { id, path });
    assert.deepEqual(resolveNotice(`guides/compliance/notices/${path}`), { id, path });
    if (!path.endsWith(".md")) continue;
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    assert.ok(source.includes(`\nid: ${id}\n`));
  }
  assert.throws(() => resolveNotice("../README.md"), /Unknown notice/);
  const result = await renderNoticePlan(sample);
  const items = result.people.flatMap((person) => person.notices);
  assert.equal(new Set(items.map((item) => item.id)).size, 6);
  assert.ok(items.every((item) => item.markdown?.startsWith("# ") && !item.markdown.includes("${")));
  assert.equal((items.find((item) => item.id === "employer-chip").markdown.match(/^## /gm) ?? []).length, 39);
  const annual = items.find((item) => item.id === "medicare-part-d-noncreditable" && item.trigger === "annual");
  assert.doesNotMatch(annual.markdown, /coverage under .* changes on/);
  assert.match(items.find((item) => item.trigger === "drug-status-change").markdown, /changes on October 1, 2026/);
  assert.match(items.find((item) => item.id === "medicare-part-d-creditable").markdown, /September 15, 2026/);
  await assert.rejects(renderNotice("whcra-annual", { plan: { contact: { phone: "" } } }), /nonempty/);
  await assert.rejects(renderNotice("hipaa-special-enrollment", { plan: { specialEnrollmentDays: 12 } }), /at least 30/);
});

test("rejects malformed inputs and emits a review for historic CHIP cycles", () => {
  assert.throws(() => generateNoticePlan({ ...sample, asOf: "2026-02-29" }), /valid calendar date/);
  assert.throws(() => generateNoticePlan({ ...sample, people: [{ id: "a", zip: 2108 }] }), /ZIP or ZIP\+4/);
  assert.throws(() => generateNoticePlan({ ...sample, people: [{ id: "a", drugOptionIds: ["wrong"] }] }), /configured option IDs/);
  const { people } = generateNoticePlan({ ...sample, annual: { chipDate: "2026-01-01" } });
  assert.match(people[0].review[0].reason, /in effect for this distribution date/);
});

test("schedules an advance Part D notice for confirmed future initial enrollment", async () => {
  const data = {
    ...sample, annual: {}, documentDate: "2026-09-19",
    people: [{
      id: "future-eligible", partDEligible: false, drugOptionIds: ["standard-2026"],
      events: [{ type: "part-d-initial-enrollment", date: "2026-10-01" }],
    }],
  };
  const { people: [person] } = await renderNoticePlan(data);
  assert.equal(person.notices[0].dueOn, "2026-09-30");
  assert.match(person.notices[0].markdown, /applicable on \*\*October 1, 2026\*\*/);
  assert.match(person.notices[0].markdown, /\*\*Date\*\* · September 19, 2026/);
  await assert.rejects(renderNotice("medicare-part-d-creditable", {
    plan: sample.plan, drugOption: sample.plan.drugOptions[1], notice: { date: sample.asOf, coverageOn: "2026-10-01" },
  }), /confirmed creditable/);
  assert.throws(() => generateNoticePlan({ ...sample, annual: { medicareyear: 2026 } }), /Unknown annual field/);
});

test("requires CHIP source confirmation and treats inferred exclusions as review", () => {
  const ohio = { id: "zip-only", role: "employee", zip: "43215" };
  const input = { ...sample, people: [ohio] };
  assert.deepEqual(generateNoticePlan(input).people[0].notices, []);
  assert.match(generateNoticePlan(input).people[0].review[0].reason, /before excluding/);
  const nationwide = generateNoticePlan({ ...input, plan: { ...input.plan, chipDistribution: "all-employees" } });
  assert.equal(nationwide.people[0].notices[0].id, "employer-chip");
  const stale = generateNoticePlan({
    ...input, asOf: "2029-09-01", annual: { chipDate: "2029-09-01", chipSourcesVerifiedOn: "2026-09-15" },
  });
  assert.deepEqual(stale.people[0].notices, []);
  assert.match(stale.people[0].review[0].reason, /Verify the DOL model/);
});

test("groups only matching household deliveries at the same address and records fulfillment by obligation", () => {
  const recipient = { ...sample.people[1], householdId: "confirmed-household", deliveryAddressId: "verified-address-a" };
  const input = {
    ...sample, asOf: "2026-11-01", annual: { medicareYear: 2026 },
    people: [
      recipient,
      { ...recipient, id: "same-address" },
      { ...recipient, id: "separate-address", deliveryAddressId: "verified-address-b" },
    ],
  };
  const scheduled = generateNoticePlan(input);
  assert.deepEqual(scheduled.deliveryGroups.map((group) => group.recipients.length), [2, 1]);
  const [{ obligationId }] = scheduled.people[0].notices;
  const confirmed = generateNoticePlan({
    ...input, deliveryHistory: [{ obligationId, deliveredOn: "2026-10-16", evidenceRef: "record-1" }],
  });
  assert.equal(confirmed.people[0].notices[0].status, "delivered");
  assert.equal(confirmed.people[0].notices[0].delivery.onTime, false);
  assert.equal(confirmed.people[1].notices[0].status, "pending");
  assert.deepEqual(confirmed.deliveryGroups.map((group) => group.recipients.length), [1, 1]);
  assert.throws(() => generateNoticePlan({ ...input, plan: { drugOptions: input.plan.drugOptions }, deliveryHistory: [] }), /requires an array and plan.id/);
});

const administration = JSON.parse(await readFile(new URL("sample-administration.json", import.meta.url)));

test("renders Marketplace and COBRA models and schedules SBC delivery using approved documents", async () => {
  const { people: [employee, qualified, renewal] } = await renderNoticePlan(administration);
  assert.deepEqual(employee.notices.map((item) => [item.id, item.dueOn, item.status]), [
    ["marketplace-offer", "2026-09-15", "pending"], ["cobra-general", "2026-12-30", "pending"], ["sbc", "2026-09-15", "manual"],
  ]);
  assert.match(employee.notices[0].markdown, /212-555-0100/);
  assert.match(employee.notices[1].markdown, /General Notice of COBRA/);
  assert.equal(qualified.notices[0].dueOn, "2026-11-13");
  assert.match(qualified.notices[0].markdown, /Jordan Example/);
  assert.deepEqual(renewal.notices.map(({ dueOn }) => dueOn), ["2026-12-02", "2026-09-25"]);
  assert.ok(renewal.notices.every(({ documentRef, markdown }) => documentRef && !markdown));
  assert.equal(resolveNotice("sbc").path, "models/source/cms-sbc-template.pdf");
});

test("calculates COBRA participant-reported deadlines and early termination, and renders the no-offer Marketplace model", async () => {
  const { plan } = administration;
  const input = {
    ...administration,
    plan: { ...plan, marketplace: { ...plan.marketplace, offersHealthPlan: false } },
    people: [{
      id: "employee", name: "Example Beneficiary", role: "employee",
      events: [
        { type: "hire", date: "2026-09-15" },
        { type: "cobra-unavailability", date: "2026-09-12", employerReported: false, details: { reason: "The request did not establish a qualifying event." } },
        { type: "cobra-early-termination", date: "2026-09-14", terminationOn: "2026-09-30",
          details: { reason: "The employer ceased to maintain a group health plan.", alternativeCoverageRights: "Conversion coverage is unavailable under the plan. Contact the Marketplace about eligibility for other coverage." } },
      ],
    }],
  };
  const { people: [employee] } = await renderNoticePlan(input);
  assert.deepEqual(employee.notices.map(({ id, dueOn, dateBasis }) => [id, dueOn, dateBasis]), [
    ["marketplace-no-offer", "2026-09-15", "at-hire"],
    ["cobra-unavailability", "2026-09-26", "deadline"],
    ["cobra-early-termination", null, "as-soon-as-practicable"],
  ]);
  assert.match(employee.notices[0].markdown, /does not offer/);
  assert.match(employee.notices[1].markdown, /did not establish a qualifying event/);
  assert.match(employee.notices[2].markdown, /September 30, 2026/);
});

test("honors the insured SBC renewal exception and keeps missing dates or render fields manual", async () => {
  const input = {
    ...administration, documentDate: "2026-11-01",
    people: [administration.people[1], {
      id: "renews", events: [
        { type: "sbc-renewal-automatic", date: "2027-01-01", carrierRenewalPending: true,
          carrierConfirmedOn: "2026-12-04", carrierIssuedOn: "2026-12-08", benefitOptionIds: ["medical-2027"] },
        { type: "sbc-renewal-automatic", date: "2028-01-01", carrierRenewalPending: true, benefitOptionIds: ["medical-2027"] },
      ],
    }],
  };
  const result = await renderNoticePlan(input);
  const [qualified, renews] = result.people;
  assert.equal(qualified.notices[0].status, "manual");
  assert.match(qualified.notices[0].renderError, /at least 60 days/);
  assert.equal(renews.notices[0].dueOn, "2026-12-15");
  assert.equal(renews.notices[1].status, "manual");
  assert.equal(renews.notices[1].dateBasis, "awaiting-carrier");
  assert.deepEqual(result.deliveryGroups.flatMap(({ recipients }) => recipients.map(({ personId }) => personId)), ["renews"]);
});

const stateSample = JSON.parse(await readFile(new URL("sample-state-continuation.json", import.meta.url)));

test("uses the policy's governing law for state continuation and routes unconfigured states to review", async () => {
  const { people: [california, newYork, texas, washington], deliveryGroups } = await renderNoticePlan(stateSample);
  assert.equal(california.residence.state, "NV");
  assert.deepEqual(california.notices.map(({ id, dueOn, responsibleParty }) => [id, dueOn, responsibleParty]), [
    ["ca-cobra-employer-report", "2026-12-17", "employer"],
    ["ca-cobra-election", "2026-12-03", "carrier"],
  ]);
  assert.equal(california.notices[0].recipientType, "carrier");
  assert.deepEqual(ids(newYork), ["ny-continuation-election"]);
  assert.equal(newYork.notices[0].dueOn, null);
  assert.equal(texas.notices[0].noticeWindowOpensOn, "2026-11-02");
  assert.equal(texas.notices[0].dueOn, "2026-12-02");
  assert.equal(washington.review[0].jurisdiction, "WA");
  assert.equal(washington.review[0].id, "state-continuation");
  assert.deepEqual(deliveryGroups, []);
});

test("Texas uses five business days for late discovery and distinguishes federal-only elections", () => {
  const input = structuredClone(stateSample);
  const event = input.people[2].events[0];
  const getTexas = () => generateNoticePlan(input).people[2];
  event.coverageLossOn = "2026-12-01";
  event.date = "2026-11-24";
  assert.equal(getTexas().notices[0].dueOn, "2026-12-02");
  delete input.businessClosedDates;
  assert.match(getTexas().review[0].reason, /nonbusiness dates/);
  delete event.stateContinuationElected;
  assert.match(getTexas().review[0].reason, /only federal COBRA/);
  event.stateContinuationElected = true;
  assert.deepEqual(getTexas().notices, []);
  assert.deepEqual(getTexas().review, []);
});

test("state continuation remains independent of federal COBRA and preserves evidence across receipt updates", () => {
  const input = structuredClone(stateSample);
  input.plan.cobraApplies = false;
  const [employee] = input.people;
  const before = generateNoticePlan(input).people[0].notices[0];
  employee.events[0].noticeReceivedOn = "2026-11-20";
  employee.events[0].coverageLossOn = "2026-12-02";
  input.deliveryHistory = [{ obligationId: before.obligationId, deliveredOn: "2026-11-20", evidenceRef: "carrier-receipt" }];
  const [report, election] = generateNoticePlan(input).people[0].notices;
  assert.equal(report.status, "delivered");
  assert.equal(report.delivery.onTime, true);
  assert.equal(election.dueOn, "2026-12-04");
  input.plan.benefitOptions[0].stateContinuation = { funding: "self-funded-erisa" };
  assert.deepEqual(generateNoticePlan(input).people[0].notices, []);
  input.plan.benefitOptions[0].stateContinuation = { funding: "fully-insured", policyState: "NY", regime: "ca-dmhc" };
  assert.throws(() => generateNoticePlan(input), /regime must match/);
});

test("sends state and ZIP conflicts to CHIP review unless distributing to all employees", () => {
  const input = { ...sample, people: [{ id: "conflict", role: "employee", state: "OH", zip: "10001" }] };
  const [person] = generateNoticePlan(input).people;
  assert.deepEqual(person.residence.zipConflict, ["NY"]);
  assert.deepEqual(person.notices, []);
  assert.match(person.review[0].reason, /different states/);
  input.plan = { ...input.plan, chipDistribution: "all-employees" };
  assert.deepEqual(ids(generateNoticePlan(input).people[0]), ["employer-chip"]);
});

test("renders the California employer report for carrier delivery", async () => {
  const markdown = await renderNotice("ca-cobra-employer-report", {
    plan: { sponsorName: "Example Employer", contact: { name: "Benefits", phone: "555-0100" } },
    carrier: { name: "Example Health Plan", groupContractId: "GROUP-42" },
    recipient: { name: "Example Employee", memberId: "MEMBER-42" },
    notice: { date: "2026-11-29" },
    event: { ...stateSample.people[0].events[0], lossReason: "Termination of employment" },
  });
  assert.match(markdown, /GROUP-42/);
  assert.match(markdown, /Termination of employment/);
  assert.match(markdown, /2026-11-17/);
});

const prioritySample = JSON.parse(await readFile(new URL("sample-priority-state-notices.json", import.meta.url)));

test("renders New York and Ohio notices with separate employment and policy deadlines", async () => {
  const { people: [newYork, ohio, pennsylvania, texas], deliveryGroups } = await renderNoticePlan(prioritySample);
  assert.equal(newYork.residence.state, "NJ");
  assert.equal(newYork.notices[0].jurisdiction, "NY");
  assert.equal(newYork.notices[0].dueOn, "2026-12-02");
  assert.match(newYork.notices[0].markdown, /terminated effective \*\*November 24, 2026\*\*/);
  assert.match(newYork.notices[0].markdown, /Group medical coverage ends on November 30, 2026/);
  assert.match(newYork.notices[0].markdown, /Group dental coverage ends on November 24, 2026/);
  assert.equal(ohio.notices[0].dueOn, "2026-11-25");
  assert.match(ohio.notices[0].markdown, /\$407\.25/);
  assert.equal(pennsylvania.notices[0].dueOn, "2026-12-04");
  assert.equal(pennsylvania.notices[0].recipientType, "carrier");
  assert.equal(pennsylvania.notices[0].responsibleParty, "administrator");
  assert.equal(texas.notices[0].dueOn, "2026-11-27");
  assert.equal(texas.notices[0].dependentElectionDueOn, "2027-01-22");
  assert.equal(texas.notices[0].responsibleParty, "policyholder");
  assert.match(texas.notices[0].reason, /premium and necessary enrollment forms/);
  assert.deepEqual(deliveryGroups.flatMap(({ recipients }) => recipients.map(({ personId }) => personId)), ["employee-ny", "employee-oh"]);
});

test("flags missing facts for New York, Ohio, and Texas and keeps other regimes on review", () => {
  const input = structuredClone(prioritySample);
  const [newYork, ohio, pennsylvania, texas] = input.people;
  delete newYork.events[0].benefitCancellations;
  delete ohio.events[0].terminationCommunicatedOn;
  delete texas.events[0].noticeReceivedOn;
  pennsylvania.events[0].benefitOptionIds = ["medical-oh"];
  const { people } = generateNoticePlan(input);
  assert.deepEqual(people.map((person) => person.notices), [[], [], [], []]);
  assert.equal(people[0].review[0].dueOn, "2026-12-02");
  assert.match(people[0].review[0].reason, /exact cancellation dates/);
  assert.match(people[1].review[0].reason, /termination communication date/);
  assert.match(people[2].review[0].reason, /this policy and event/);
  assert.match(people[3].review[0].reason, /received notice/);
});

test("uses a nonstandard working week and preserves separate evidence for carrier and family notices", () => {
  const input = structuredClone(prioritySample);
  input.people[0].events[0].workingWeekdays = [1, 2, 3, 4, 5, 6];
  input.people[1].events[0].monthlyContribution = 0;
  input.people[3].events[0].familyEvent = "severance";
  const { people } = generateNoticePlan(input);
  assert.equal(people[0].notices[0].dueOn, "2026-12-01");
  assert.deepEqual(ids(people[1]), ["oh-continuation-election"]);
  assert.match(people[3].notices[0].citation, /308\(b\)/);
  input.deliveryHistory = [
    { obligationId: people[2].notices[0].obligationId, deliveredOn: "2026-11-29", evidenceRef: "carrier-confirmation" },
    { obligationId: people[3].notices[0].obligationId, deliveredOn: "2026-11-27", evidenceRef: "dependent-packet" },
  ];
  const result = generateNoticePlan(input).people;
  assert.equal(result[2].notices[0].delivery.onTime, true);
  assert.equal(result[3].notices[0].status, "delivered");
  assert.equal(result[3].notices[0].delivery.onTime, null);
});

test("validates priority notice inputs and confines the New York letter to New York employment", () => {
  const input = structuredClone(prioritySample);
  input.people[0].events[0].employmentState = "NJ";
  assert.deepEqual(ids(generateNoticePlan(input).people[0]), []);
  input.people[0].events[0].workingWeekdays = [];
  assert.throws(() => generateNoticePlan(input), /workingWeekdays/);
  delete input.people[0].events[0].workingWeekdays;
  input.people[1].events[0].monthlyContribution = 407.251;
  assert.throws(() => generateNoticePlan(input), /monthlyContribution/);
  input.people[1].events[0].monthlyContribution = 407.25;
  input.people[2].events[0].date = "2026-11-30";
  assert.throws(() => generateNoticePlan(input), /election date is after asOf/);
});
