import { describe, expect, it } from "vitest";
import {
  applicationNumberFromRecord,
  applicationType,
  drugNamesFromRecord,
  drugsFdaSubjectId,
  isApproved,
  isNegativeDecision,
  labelsFromRecord,
  latestSubmission,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  normalized,
  parseDrugsFdaSubjectId,
  parseOpenFdaDate,
  priorityFromRecord,
  quoteSearchValue,
  statusFromRecord,
  subjectFromRecord,
} from "./index";

const config = {
  apiUrl: "https://api.fda.gov",
  search: "openfda.brand_name:Advil",
  limit: 50,
};

const record = {
  application_number: "NDA022565",
  sponsor_name: "HALEON US HOLDINGS",
  openfda: {
    application_number: ["NDA022565"],
    brand_name: ["ADVIL CONGESTION RELIEF"],
    generic_name: ["IBUPROFEN; PHENYLEPHRINE HYDROCHLORIDE"],
    manufacturer_name: ["HALEON US HOLDINGS"],
    substance_name: ["IBUPROFEN", "PHENYLEPHRINE HYDROCHLORIDE"],
  },
  products: [
    {
      product_number: "001",
      reference_drug: "No",
      brand_name: "ADVIL CONGESTION RELIEF",
      active_ingredients: [
        { name: "IBUPROFEN", strength: "200MG" },
        { name: "PHENYLEPHRINE HYDROCHLORIDE", strength: "10MG" },
      ],
      reference_standard: "No",
      dosage_form: "TABLET",
      route: "ORAL",
      marketing_status: "Over-the-counter",
    },
  ],
  submissions: [
    {
      submission_type: "ORIG",
      submission_number: "1",
      submission_status: "AP",
      submission_status_date: "20091218",
    },
    {
      submission_type: "SUPPL",
      submission_number: "9",
      submission_status: "AP",
      submission_status_date: "20211119",
    },
  ],
};

describe("openFDA Drugs@FDA helpers", () => {
  it("builds ids", () => {
    expect(drugsFdaSubjectId("NDA022565")).toBe("openfda.drugsfda_application:NDA022565");
    expect(parseDrugsFdaSubjectId("openfda.drugsfda_application:NDA022565")).toBe("NDA022565");
    expect(quoteSearchValue('a "quoted" value')).toBe('"a \\"quoted\\" value"');
  });

  it("maps records to subjects", () => {
    const subject = subjectFromRecord(config, record, "2026-05-29T16:00:00Z");
    expect(subject.id).toBe("openfda.drugsfda_application:NDA022565");
    expect(subject.kind).toBe("openfda.drugsfda_application");
    expect(subject.title).toBe("ADVIL CONGESTION RELIEF (NDA022565)");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("ap");
    expect(subject.assignee).toBe("HALEON US HOLDINGS");
    expect(subject.priority).toBe(2);
    expect(subject.custom?.latest_submission).toEqual(record.submissions[1]);
  });

  it("extracts application fields", () => {
    expect(applicationNumberFromRecord(record)).toBe("NDA022565");
    expect(applicationType("NDA022565")).toBe("NDA");
    expect(drugNamesFromRecord(record)).toEqual([
      "ADVIL CONGESTION RELIEF",
      "IBUPROFEN",
      "PHENYLEPHRINE HYDROCHLORIDE",
      "IBUPROFEN; PHENYLEPHRINE HYDROCHLORIDE",
    ]);
    expect(latestSubmission(record)).toEqual(record.submissions[1]);
    expect(nativeStatus(record)).toBe("ap");
    expect(isApproved(record)).toBe(true);
    expect(isNegativeDecision(record)).toBe(false);
    expect(statusFromRecord({ ...record, submissions: [{ submission_status: "TA", submission_status_date: "20200101" }] })).toBe("blocked");
    expect(priorityFromRecord({ ...record, products: [{ marketing_status: "Prescription" }] })).toBe(1);
  });

  it("labels and filters records", () => {
    expect(labelsFromRecord(config, record)).toEqual([
      "openfda",
      "drugsfda-application",
      "ap",
      "search:openfda.brand_name:Advil",
      "application_type:NDA",
      "sponsor:HALEON US HOLDINGS",
      "marketing_status:over-the-counter",
      "route:ORAL",
      "dosage_form:TABLET",
      "drug:ADVIL CONGESTION RELIEF",
      "drug:IBUPROFEN",
      "drug:PHENYLEPHRINE HYDROCHLORIDE",
      "drug:IBUPROFEN; PHENYLEPHRINE HYDROCHLORIDE",
      "submission_type:SUPPL",
      "submission_year:2021",
    ]);
    expect(normalized("Over-the-counter")).toBe("over-the-counter");
    expect(matchesConfiguredFilters({ ...config, localDrug: "ibuprofen", localSponsor: "haleon", localApplicationType: "nda" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localApplicationType: "ANDA" }, record)).toBe(false);
    expect(matchesConfiguredFilters({ ...config, localQuery: "phenylephrine" }, record)).toBe(true);
    expect(matchesFilters(config, record, { labels_all: ["openfda", "drugsfda-application", "ap"] })).toBe(true);
  });

  it("normalizes openFDA dates", () => {
    expect(parseOpenFdaDate("20211119")).toBe("2021-11-19T00:00:00.000Z");
    expect(parseOpenFdaDate(undefined)).toBeUndefined();
  });
});
