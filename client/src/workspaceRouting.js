const SUPPORTED_ROLES = new Set([
  "admin", "admin_general", "university_admin",
  "faculty_manager", "program_manager", "professor", "student", "delegate"
]);

export function getAvailableWorkspaceRoles(user) {
  const workspaceRoles = Array.isArray(user?.workspaces)
    ? user.workspaces.map(item => item?.role)
    : [];
  const baseRole = user?.baseRole === "applicant" ? null : user?.baseRole;
  const raw = [...new Set([...workspaceRoles, baseRole].filter(role => typeof role === "string" && role))];
  const normalized = raw.map(role => role === "admin" && raw.includes("admin_general") ? "admin_general" : role);
  return [...new Set(normalized.filter(role => SUPPORTED_ROLES.has(role)))];
}

export function resolveActiveWorkspaceRole(roles, selectedRole, accountRole) {
  const available = Array.isArray(roles) ? roles : [];
  const normalize = role => role === "admin" && available.includes("admin_general") ? "admin_general" : role;
  const selected = normalize(selectedRole);
  if (available.includes(selected)) return selected;
  const preferred = normalize(accountRole);
  if (available.includes(preferred)) return preferred;
  return available[0] || null;
}

export function getWorkspacePortal(role) {
  if (role === "admin" || role === "admin_general") return "general-admin";
  if (role === "university_admin") return "university-admin";
  if (role === "faculty_manager") return "faculty-manager";
  if (role === "program_manager") return "program-manager";
  if (role === "professor") return "professor";
  if (role === "student" || role === "delegate") return "student";
  return null;
}
