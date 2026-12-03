import { spawnSync } from "node:child_process";

const result = spawnSync("npm", ["audit", "--json"], { encoding: "utf8" });
try {
  const report = JSON.parse(result.stdout || "{}");
  for (const [name, vulnerability] of Object.entries(report.vulnerabilities || {})) {
    const via = (vulnerability.via || []).map(item =>
      typeof item === "string" ? item : `${item.title} [${item.range || "range non précisée"}]`
    );
    console.log(`AUDIT ${vulnerability.severity.toUpperCase()} ${name} | direct=${vulnerability.isDirect} | fix=${JSON.stringify(vulnerability.fixAvailable)} | via=${via.join("; ")}`);
    console.log(`AUDIT_PATH ${name}: ${(vulnerability.nodes || []).join(", ")}`);
  }
  console.log("AUDIT_TOTALS", JSON.stringify(report.metadata?.vulnerabilities || {}));
} catch {
  console.log("AUDIT_REPORT_UNAVAILABLE", result.stderr || result.stdout || "empty audit response");
}
