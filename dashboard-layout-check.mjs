import assert from "node:assert/strict";
const origin="https://ca-analytics.satisfai.cx";
const res=await fetch(origin+"/dashboard");
const html=await res.text();
const paths=[...html.matchAll(/(?:href|src)="(\/assets\/[^"]+\.(?:css|js))"/g)].map(x=>x[1]);
const files=await Promise.all(paths.map(p=>fetch(origin+p).then(r=>r.text())));
const assets=files.join("\n");
console.log("PUBLIC",res.status,paths,assets.includes("db-kpi-label"),assets.includes("db-mobile-scope"));
assert.ok(res.ok&&assets.includes("db-kpi-label")&&assets.includes("db-mobile-scope")&&assets.includes("db-selected-filters"));
