import assert from "node:assert/strict";
import test from "node:test";
import {
  getAvailableWorkspaceRoles,
  getWorkspacePortal,
  resolveActiveWorkspaceRole
} from "./workspaceRouting.js";

test("every supported account role resolves to its intended portal", () => {
  const cases = [
    ["admin", "general-admin"],
    ["admin_general", "general-admin"],
    ["university_admin", "university-admin"],
    ["faculty_manager", "faculty-manager"],
    ["program_manager", "program-manager"],
    ["professor", "professor"],
    ["student", "student"],
    ["delegate", "student"]
  ];
  for (const [role, portal] of cases) assert.equal(getWorkspacePortal(role), portal);
});

test("an unknown role never falls through to the student portal", () => {
  assert.equal(getWorkspacePortal("unknown_role"), null);
  assert.equal(resolveActiveWorkspaceRole(["unknown_role"], "", "unknown_role"), "unknown_role");
});

test("a selected workspace must belong to the account's authorized workspace list", () => {
  assert.equal(resolveActiveWorkspaceRole(["professor", "student"], "faculty_manager", "student"), "student");
  assert.equal(resolveActiveWorkspaceRole(["professor", "student"], "professor", "student"), "professor");
});

test("general administrator aliases resolve to the authorized general administrator workspace", () => {
  const roles = getAvailableWorkspaceRoles({
    role: "admin",
    baseRole: "admin",
    workspaces: [{ role: "admin_general" }]
  });
  assert.deepEqual(roles, ["admin_general"]);
  assert.equal(resolveActiveWorkspaceRole(roles, "", "admin"), "admin_general");
});

test("applicant accounts do not receive an operational workspace before approval", () => {
  const roles = getAvailableWorkspaceRoles({
    role: "applicant",
    baseRole: "applicant",
    workspaces: [],
    roleApplications: [{ status: "pending" }]
  });
  assert.deepEqual(roles, []);
});

test("unrecognized role assignments are not mapped to a privileged portal", () => {
  const roles = getAvailableWorkspaceRoles({
    baseRole: "student",
    workspaces: [{ role: "platform_owner" }]
  });
  assert.deepEqual(roles, ["student"]);
  assert.equal(getWorkspacePortal("platform_owner"), null);
});


test("multi-role accounts retain every distinct authorized workspace without duplicating roles", () => {
  const user = {
    role: "professor",
    baseRole: "student",
    workspaces: [
      { role: "university_admin", universityId: 10 },
      { role: "faculty_manager", universityId: 10, facultyId: 4 },
      { role: "professor", universityId: 10, courseId: 21 },
      { role: "professor", universityId: 12, courseId: 45 }
    ]
  };
  const roles = getAvailableWorkspaceRoles(user);
  assert.deepEqual(roles, ["university_admin", "faculty_manager", "professor", "student"]);
  assert.equal(resolveActiveWorkspaceRole(roles, "faculty_manager", user.role), "faculty_manager");
  assert.equal(resolveActiveWorkspaceRole(roles, "student", user.role), "student");
  assert.equal(getWorkspacePortal("university_admin"), "university-admin");
  assert.equal(getWorkspacePortal("faculty_manager"), "faculty-manager");
  assert.equal(getWorkspacePortal("professor"), "professor");
  assert.equal(getWorkspacePortal("student"), "student");
});
