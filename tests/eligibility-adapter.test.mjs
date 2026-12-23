import assert from "node:assert";
import { evaluateFromRows as f } from "../src/eligibility/adapter.mjs";
const now=Date.parse("2026-12-22"), row={id:"a",rule_group:"applicant_type",applicant_type:"ngo",decision:"allow",is_mandatory:true,source_url:"https://x.invalid",source_quote:"q",source_hash:"h",source_retrieved_at:"2026-12-20",verification_status:"confirmed"};
const run=(rows,type="ngo")=>f({applicant:{type},rows,deadline:"2027-01-01",now}).outcome;
assert.equal(run([row]),"ELIGIBLE"); assert.equal(run([row],"community_group"),"BLOCKED");
assert.equal(run([{...row,decision:"deny"}]),"INELIGIBLE"); assert.equal(run([row,{...row,id:"b",decision:"deny"}]),"BLOCKED");
assert.equal(run([{...row,verification_status:"pending"}]),"BLOCKED"); console.log("adapter ok");
