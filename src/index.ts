import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-openfda-drugsfda-applications";
const VERSION = "0.1.0";
const SUBJECT_KIND = "openfda.drugsfda_application";
const DEFAULT_API_URL = "https://api.fda.gov";
const DEFAULT_SEARCH = "openfda.brand_name:Advil";

interface Config {
  apiUrl: string;
  search: string;
  localQuery?: string;
  localDrug?: string;
  localSponsor?: string;
  localApplicationType?: string;
  limit: number;
}

interface ActiveIngredient {
  name?: string;
  strength?: string;
}

interface DrugsFdaProduct {
  product_number?: string;
  reference_drug?: string;
  brand_name?: string;
  active_ingredients?: ActiveIngredient[];
  reference_standard?: string;
  dosage_form?: string;
  route?: string;
  marketing_status?: string;
  te_code?: string;
}

interface DrugsFdaSubmission {
  submission_type?: string;
  submission_number?: string;
  submission_status?: string;
  submission_status_date?: string;
  submission_class_code?: string;
  submission_class_code_description?: string;
  application_docs?: Array<{ id?: string; url?: string; date?: string; type?: string; title?: string }>;
}

interface OpenFdaDrugsFdaFields {
  application_number?: string[];
  brand_name?: string[];
  generic_name?: string[];
  manufacturer_name?: string[];
  product_ndc?: string[];
  rxcui?: string[];
  substance_name?: string[];
}

interface OpenFdaDrugsFdaApplication {
  application_number?: string;
  sponsor_name?: string;
  openfda?: OpenFdaDrugsFdaFields;
  products?: DrugsFdaProduct[];
  submissions?: DrugsFdaSubmission[];
}

interface OpenFdaResponse {
  meta?: { last_updated?: string; results?: { total?: number; limit?: number; skip?: number } };
  results?: OpenFdaDrugsFdaApplication[];
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("OPENFDA_DRUGSFDA_API_URL"), DEFAULT_API_URL),
    search: optionalEnv("OPENFDA_DRUGSFDA_SEARCH") ?? DEFAULT_SEARCH,
    localQuery: optionalEnv("OPENFDA_DRUGSFDA_LOCAL_QUERY"),
    localDrug: optionalEnv("OPENFDA_DRUGSFDA_DRUG"),
    localSponsor: optionalEnv("OPENFDA_DRUGSFDA_SPONSOR"),
    localApplicationType: optionalEnv("OPENFDA_DRUGSFDA_APPLICATION_TYPE"),
    limit: readPositiveInt(optionalEnv("OPENFDA_DRUGSFDA_LIMIT"), 50, 1000),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function quoteSearchValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function drugsFdaSubjectId(applicationNumber: string): string {
  return `${SUBJECT_KIND}:${encodePart(applicationNumber)}`;
}

function parseDrugsFdaSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const applicationNumber = decodePart(raw).trim();
  if (!applicationNumber) throw new Error(`expected id '${SUBJECT_KIND}:<application-number>', got '${id}'`);
  return applicationNumber;
}

function applicationNumberFromRecord(record: OpenFdaDrugsFdaApplication): string {
  return record.application_number ?? record.openfda?.application_number?.[0] ?? "";
}

function compact(values: Array<string | undefined>): string[] {
  return values.filter((value): value is string => Boolean(value));
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function drugNamesFromRecord(record: OpenFdaDrugsFdaApplication): string[] {
  return unique(
    compact([
      ...(record.products ?? []).map((product) => product.brand_name),
      ...(record.products ?? []).flatMap((product) => (product.active_ingredients ?? []).map((ingredient) => ingredient.name)),
      ...(record.openfda?.brand_name ?? []),
      ...(record.openfda?.generic_name ?? []),
      ...(record.openfda?.substance_name ?? []),
    ]),
  );
}

function normalized(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function parseOpenFdaDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^\d{8}$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    return new Date(`${year}-${month}-${day}T00:00:00.000Z`).toISOString();
  }
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function latestSubmission(record: OpenFdaDrugsFdaApplication): DrugsFdaSubmission | undefined {
  return [...(record.submissions ?? [])].sort((a, b) => (parseOpenFdaDate(b.submission_status_date) ?? "").localeCompare(parseOpenFdaDate(a.submission_status_date) ?? ""))[0];
}

function earliestSubmissionDate(record: OpenFdaDrugsFdaApplication): string | undefined {
  return (record.submissions ?? [])
    .map((submission) => parseOpenFdaDate(submission.submission_status_date))
    .filter((value): value is string => Boolean(value))
    .sort()[0];
}

function applicationType(applicationNumber: string): string | undefined {
  const match = applicationNumber.match(/^[A-Z]+/i);
  return match?.[0].toUpperCase();
}

function nativeStatus(record: OpenFdaDrugsFdaApplication): string {
  return normalized(latestSubmission(record)?.submission_status) ?? "unknown";
}

function isApproved(record: OpenFdaDrugsFdaApplication): boolean {
  const status = (latestSubmission(record)?.submission_status ?? "").toUpperCase();
  return status === "AP" || status.includes("APPROV");
}

function isNegativeDecision(record: OpenFdaDrugsFdaApplication): boolean {
  const status = (latestSubmission(record)?.submission_status ?? "").toUpperCase();
  return status === "TA" || status === "CR" || status.includes("WITHDRAW") || status.includes("DEN");
}

function statusFromRecord(record: OpenFdaDrugsFdaApplication): SubjectStatus {
  if (isNegativeDecision(record)) return "blocked";
  if (isApproved(record)) return "done";
  return "ready";
}

function priorityFromRecord(record: OpenFdaDrugsFdaApplication): number {
  const statuses = (record.products ?? []).map((product) => product.marketing_status?.toLowerCase() ?? "");
  if (statuses.some((status) => status.includes("prescription"))) return 1;
  if (statuses.some((status) => status.includes("over-the-counter"))) return 2;
  if (isNegativeDecision(record)) return 1;
  return 3;
}

function labelsFromRecord(config: Config, record: OpenFdaDrugsFdaApplication): string[] {
  const applicationNumber = applicationNumberFromRecord(record);
  const labels = new Set<string>(["openfda", "drugsfda-application", nativeStatus(record), `search:${config.search}`]);
  const type = applicationType(applicationNumber);
  if (type) labels.add(`application_type:${type}`);
  if (record.sponsor_name) labels.add(`sponsor:${record.sponsor_name}`);
  for (const status of unique(compact((record.products ?? []).map((product) => product.marketing_status))).slice(0, 3)) labels.add(`marketing_status:${normalized(status)}`);
  for (const route of unique(compact((record.products ?? []).map((product) => product.route))).slice(0, 3)) labels.add(`route:${route}`);
  for (const form of unique(compact((record.products ?? []).map((product) => product.dosage_form))).slice(0, 3)) labels.add(`dosage_form:${form}`);
  for (const drug of drugNamesFromRecord(record).slice(0, 5)) labels.add(`drug:${drug}`);
  const latest = latestSubmission(record);
  if (latest?.submission_type) labels.add(`submission_type:${latest.submission_type}`);
  if (latest?.submission_status_date?.length === 8) labels.add(`submission_year:${latest.submission_status_date.slice(0, 4)}`);
  return [...labels];
}

function subjectFromRecord(config: Config, record: OpenFdaDrugsFdaApplication, fetchedAt = new Date().toISOString()): Subject {
  const applicationNumber = applicationNumberFromRecord(record);
  const latest = latestSubmission(record);
  const firstProduct = record.products?.[0];
  const title = `${firstProduct?.brand_name ?? drugNamesFromRecord(record)[0] ?? "Drugs@FDA application"} (${applicationNumber})`;
  const updatedAt = parseOpenFdaDate(latest?.submission_status_date) ?? fetchedAt;
  return {
    id: drugsFdaSubjectId(applicationNumber),
    kind: SUBJECT_KIND,
    title,
    description: `${record.sponsor_name ?? "FDA drug application"}${firstProduct?.marketing_status ? `, ${firstProduct.marketing_status}` : ""}${firstProduct?.dosage_form ? `, ${firstProduct.dosage_form}` : ""}`,
    status: statusFromRecord(record),
    created_at: earliestSubmissionDate(record) ?? updatedAt,
    updated_at: updatedAt,
    labels: labelsFromRecord(config, record),
    assignee: record.sponsor_name ?? record.openfda?.manufacturer_name?.[0],
    url: applicationNumber ? `https://api.fda.gov/drug/drugsfda.json?search=application_number:${encodePart(quoteSearchValue(applicationNumber))}` : undefined,
    native_status: nativeStatus(record),
    priority: priorityFromRecord(record),
    custom: {
      application_number: applicationNumber,
      application_type: applicationType(applicationNumber),
      sponsor_name: record.sponsor_name,
      product_count: record.products?.length ?? 0,
      submission_count: record.submissions?.length ?? 0,
      latest_submission: latest ?? {},
      products: record.products ?? [],
      submissions: record.submissions ?? [],
      drug_names: drugNamesFromRecord(record),
      openfda: record.openfda ?? {},
      raw: record,
    },
  };
}

function includesAny(values: string[], needle: string): boolean {
  return values.some((value) => value.toLowerCase().includes(needle));
}

function matchesConfiguredFilters(config: Config, record: OpenFdaDrugsFdaApplication): boolean {
  if (config.localDrug && !includesAny(drugNamesFromRecord(record), config.localDrug.toLowerCase())) return false;
  if (config.localSponsor && !(record.sponsor_name ?? "").toLowerCase().includes(config.localSponsor.toLowerCase())) return false;
  if (config.localApplicationType && applicationType(applicationNumberFromRecord(record)) !== config.localApplicationType.toUpperCase()) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    applicationNumberFromRecord(record),
    record.sponsor_name,
    ...drugNamesFromRecord(record),
    ...(record.products ?? []).flatMap((product) => [product.product_number, product.marketing_status, product.dosage_form, product.route, product.te_code]),
    ...(record.submissions ?? []).flatMap((submission) => [
      submission.submission_type,
      submission.submission_number,
      submission.submission_status,
      submission.submission_class_code,
      submission.submission_class_code_description,
    ]),
    ...(record.openfda?.product_ndc ?? []),
    ...(record.openfda?.rxcui ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: OpenFdaDrugsFdaApplication, params: SubjectListParams): boolean {
  if (!applicationNumberFromRecord(record) || !matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(config, record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class OpenFdaDrugsFdaApplicationClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`openFDA API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<OpenFdaDrugsFdaApplication[]> {
    const response = await this.requestJson<OpenFdaResponse>("/drug/drugsfda.json", {
      search: this.config.search,
      limit: this.config.limit,
    });
    return response.results ?? [];
  }

  async get(applicationNumber: string): Promise<OpenFdaDrugsFdaApplication> {
    const response = await this.requestJson<OpenFdaResponse>("/drug/drugsfda.json", {
      search: `application_number:${quoteSearchValue(applicationNumber)}`,
      limit: 1,
    });
    const record = response.results?.[0];
    if (!record) throw new Error(`openFDA Drugs@FDA application not found: ${applicationNumber}`);
    return record;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: OpenFdaDrugsFdaApplicationClient; config: Config } | null = null;
  const runtime = (): { client: OpenFdaDrugsFdaApplicationClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new OpenFdaDrugsFdaApplicationClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list();
      return {
        subjects: records.filter((record) => matchesFilters(config, record, params)).map((record) => subjectFromRecord(config, record)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromRecord(config, await client.get(parseDrugsFdaSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["ap", "ta", "cr", "unknown"],
        status_dispatch_hints: [
          { native_status: "ap", status: "done" },
          { native_status: "ta", status: "blocked" },
          { native_status: "cr", status: "blocked" },
        ],
        custom_fields: [
          "application_number",
          "application_type",
          "sponsor_name",
          "product_count",
          "submission_count",
          "latest_submission",
          "products",
          "submissions",
          "drug_names",
          "openfda",
          "raw",
        ],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  OpenFdaDrugsFdaApplicationClient,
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
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "openFDA Drugs@FDA applications subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "OPENFDA_DRUGSFDA_SEARCH", description: `Optional openFDA Drugs@FDA search expression. Defaults to ${DEFAULT_SEARCH}.`, required: false },
    { name: "OPENFDA_DRUGSFDA_DRUG", description: "Optional local drug-name filter applied after fetch.", required: false },
    { name: "OPENFDA_DRUGSFDA_SPONSOR", description: "Optional local sponsor-name filter applied after fetch.", required: false },
    { name: "OPENFDA_DRUGSFDA_APPLICATION_TYPE", description: "Optional local application-type filter such as NDA, ANDA, or BLA.", required: false },
    { name: "OPENFDA_DRUGSFDA_API_URL", description: `Optional openFDA API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "OPENFDA_DRUGSFDA_LOCAL_QUERY", description: "Optional local text query applied to Drugs@FDA records after fetch.", required: false },
    { name: "OPENFDA_DRUGSFDA_LIMIT", description: "Optional maximum record count from 1 to 1000. Defaults to 50.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
