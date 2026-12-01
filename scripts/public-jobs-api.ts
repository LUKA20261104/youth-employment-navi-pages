import { SaxesParser } from "saxes";

export const publicJobsUrl = "https://apis.data.go.kr/1760000/PblJobService/getList";
export const pageSize = 10;
export const maxPage = 1000;

const announcementTypes = new Set(["e01", "e02", "e03", "e04", "e06"]);
const institutionTypes = new Set(["g01", "g02", "g03", "g04"]);
const optionalFilters = {
  institution: "Instt_nm",
  from: "Begin_de",
  to: "End_de",
  keyword: "Kwrd",
} as const;

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function readPublicJobQuery(query: Record<string, unknown>) {
  const { type, sector, page = "1" } = query;
  if (typeof type !== "string" || !announcementTypes.has(type) ||
      typeof sector !== "string" || !institutionTypes.has(sector) ||
      typeof page !== "string" || !/^\d{1,4}$/.test(page) ||
      Number(page) < 1 || Number(page) > maxPage) return null;

  const params = new URLSearchParams({
    Pblanc_ty: type,
    Instt_se: sector,
    Sort_order: "1",
    pageNo: String(Number(page)),
    numOfRows: String(pageSize),
  });
  for (const [field, parameter] of Object.entries(optionalFilters)) {
    const value = query[field];
    if (value === undefined || value === "") continue;
    if (typeof value !== "string" || value.length > 80) return null;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if ((field === "from" || field === "to") && !isDate(trimmed)) return null;
    params.set(parameter, trimmed);
  }
  const from = params.get("Begin_de");
  const to = params.get("End_de");
  if (from && to && from > to) return null;
  return { params, page: Number(page) };
}

type Failure = "request_rejected" | "auth_rejected" | "rate_limited" | "unavailable" | "invalid_response";
export class PublicJobsError extends Error {
  readonly status: Failure;

  constructor(status: Failure, code?: string) {
    super(code && /^\d{1,3}$/.test(code) ? `${status} (code ${code})` : status);
    this.status = status;
  }
}

function rejectCode(code: string) {
  if (["20", "29", "30", "31"].includes(code)) return "auth_rejected";
  if (["22", "23"].includes(code)) return "rate_limited";
  if (code === "10") return "request_rejected";
  return "unavailable";
}

const fields = ["idx", "title", "insttname", "regdate", "enddate", "type01", "type02"] as const;
type Field = (typeof fields)[number];
type Row = Partial<Record<Field, string>>;
const itemPaths = new Set(["response/body/items/item", "response/body/item"]);

function displayDate(value?: string) {
  if (!value) return null;
  const iso = value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  return isDate(iso) ? iso : null;
}

export function parsePublicJobs(xml: string) {
  const parser = new SaxesParser();
  const stack: { name: string; text: string }[] = [];
  const rows: Row[] = [];
  let row: Row | undefined;
  let code: string | undefined;
  let gatewayCode: string | undefined;
  let totalValue: string | undefined;

  parser.on("doctype", () => { throw new PublicJobsError("invalid_response"); });
  parser.on("opentag", ({ name }) => {
    stack.push({ name, text: "" });
    if (itemPaths.has(stack.map((element) => element.name).join("/"))) row = {};
  });
  const append = (text: string) => {
    const node = stack.at(-1);
    if (node) node.text += text;
  };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", ({ name }) => {
    const path = stack.map((element) => element.name).join("/");
    const text = stack.pop()?.text.trim() ?? "";
    if (path === "response/header/resultCode") code = text;
    if (path === "OpenAPI_ServiceResponse/cmmMsgHeader/returnReasonCode") gatewayCode = text;
    if (path === "response/body/totalCount") totalValue = text;
    if (row && itemPaths.has(stack.map((element) => element.name).join("/")) && fields.includes(name as Field)) {
      row[name as Field] = text;
    }
    if (row && itemPaths.has(path)) {
      rows.push(row);
      row = undefined;
    }
  });
  try {
    parser.write(xml).close();
  } catch {
    throw new PublicJobsError("invalid_response");
  }

  if (gatewayCode) throw new PublicJobsError(rejectCode(gatewayCode), gatewayCode);
  if (code === undefined) throw new PublicJobsError("invalid_response");
  if (code !== "00" && code !== "0") throw new PublicJobsError(rejectCode(code), code);
  const total = totalValue && /^\d+$/.test(totalValue) ? Number(totalValue) : NaN;
  if (!Number.isSafeInteger(total) || rows.length > total ||
      rows.some(({ idx, title }) => !idx || !title)) throw new PublicJobsError("invalid_response");

  return {
    total,
    jobs: rows.map((row) => ({
      id: row.idx!,
      title: row.title!,
      institution: row.insttname || null,
      posted: displayDate(row.regdate),
      deadline: displayDate(row.enddate),
      sector: row.type01 || null,
      type: row.type02 || null,
    })),
  };
}
