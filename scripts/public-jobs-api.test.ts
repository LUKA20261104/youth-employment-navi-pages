import assert from "node:assert/strict";
import test from "node:test";
import { parsePublicJobs, readPublicJobQuery } from "./public-jobs-api.ts";

test("공공취업정보 목록 요청에 공식 필드명과 날짜를 사용한다", () => {
  const result = readPublicJobQuery({ type: "e01", sector: "g01", page: "2", from: "2026-01-01", to: "2026-02-01", institution: "서울특별시", keyword: "지방공무원" });
  assert.equal(result?.page, 2);
  assert.deepEqual(Object.fromEntries(result!.params), {
    Pblanc_ty: "e01", Instt_se: "g01", Sort_order: "1", pageNo: "2", numOfRows: "10",
    Begin_de: "2026-01-01", End_de: "2026-02-01", Instt_nm: "서울특별시", Kwrd: "지방공무원",
  });
  assert.equal(readPublicJobQuery({ type: "e01", sector: "g01", from: "2026-02-30" }), null);
  assert.equal(readPublicJobQuery({ type: "e01", sector: "g01", from: "2026-03-01", to: "2026-02-01" }), null);
  assert.equal(readPublicJobQuery({ type: "e99", sector: "g01" }), null);
});

test("공고 XML을 읽고 조회 오류를 빈 목록과 구분한다", () => {
  const header = "<header><resultCode>00</resultCode></header>";
  const row = "<item><idx>24</idx><title><![CDATA[연구 & 채용]]></title><insttname>기관</insttname><regdate>20261124</regdate><enddate>2026-12-06</enddate><type01>g03</type01><type02>e03</type02></item>";
  assert.deepEqual(parsePublicJobs(`<response>${header}<body><items>${row}</items><totalCount>1</totalCount></body></response>`), {
    total: 1,
    jobs: [{ id: "24", title: "연구 & 채용", institution: "기관", posted: "2026-11-24", deadline: "2026-12-06", sector: "g03", type: "e03" }],
  });
  assert.deepEqual(parsePublicJobs(`<response>${header}<body><items/><totalCount>0</totalCount></body></response>`), { total: 0, jobs: [] });
  assert.throws(() => parsePublicJobs("<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>10</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>"), { status: "request_rejected" });
  assert.throws(() => parsePublicJobs("<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>"), { status: "auth_rejected" });
  assert.throws(() => parsePublicJobs("<html>문제가 발생했습니다.</html>"), { status: "invalid_response" });
});
