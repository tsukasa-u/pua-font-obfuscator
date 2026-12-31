import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("passes the verifier self-test only when the required check fails", () => {
  const result = spawnSync("bash", ["scripts/verify_examples.sh", "--self-test-failure"], {
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("MISSING_PACKAGE_IMPORT");
  expect(result.stdout).toContain("required failure detected");
});

it("detects an accidentally successful verifier instead of accepting any nonzero exit", () => {
  const result = spawnSync("bash", ["-c", `
    source scripts/verify_examples.sh
    verify_source_example() { return 0; }
    verify_failure_self_test
  `], { encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("self-test did not fail as expected");
  expect(result.stdout).not.toContain("required failure detected");
});

it("propagates a source check failure to the script caller", () => {
  const result = spawnSync("bash", ["-c", `
    source scripts/verify_examples.sh
    verify_source_example /dev/null regression
    echo unexpected-success
  `], { encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("regression:MISSING_PACKAGE_IMPORT");
  expect(result.stdout).not.toContain("unexpected-success");
});
