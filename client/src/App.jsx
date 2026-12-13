import { useEffect, useState } from "react";
import { initializeOtaUpdates } from "./otaUpdates.js";
import { startRealtimeSync } from "./realtimeSync.js";
import { request } from "./apiRequest.js";
import StudentShell from "./StudentShell.jsx";
import ProfessorShell from "./ProfessorShell.jsx";
import ProgramManagerShell from "./ProgramManagerShell.jsx";
import FacultyManagerShell from "./FacultyManagerShell.jsx";
import UniversityAdminShell from "./UniversityAdminShell.jsx";
import GeneralAdminShell from "./GeneralAdminShell.jsx";
import PlatformAnnouncementFeed from "./PlatformAnnouncementFeed.jsx";
import AcademicCourseRequestFields from "./AcademicCourseRequestFields.jsx";
import { readCatalogCache, writeCatalogCache } from "./catalogCache.js";
import { isNativeApp, getNativeSession, getNativeSessionUser, getNativeSavedEmail, saveNativeSession, clearNativeSession, ensureNativeDocumentRoot } from "./nativeStorage.js";
import { getAvailableWorkspaceRoles, getWorkspacePortal, resolveActiveWorkspaceRole } from "./workspaceRouting.js";

function Field({ label, children }) { return <label className="field"><span>{label}</span>{children}</label>; }

export default function App() {
  useEffect(() => initializeOtaUpdates(), []);

  useEffect(() => {
    if (!isNativeApp()) return;
    // Materialize the public Documents folder even before the first document download.
    ensureNativeDocumentRoot().catch(() => {
      // Folder creation is retried by the native document plugin on the next save.
    });
  }, []);
  const [token, setToken] = useState("");
  const [savedEmail, setSavedEmail] = useState("");
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    if (!token || !import.meta.env.VITE_NEON_REALTIME_URL) return undefined;
    let cancelled = false;
    let stop = () => {};
    startRealtimeSync(token).then(cleanup => {
      if (cancelled) cleanup();
      else stop = cleanup;
    }).catch(() => {
      // The cached workspace remains available when realtime is unreachable.
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    let inFlight = false;
    const refreshUser = async () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const result = await request("/auth/me", { token });
        setUser(result.user);
        if (isNativeApp()) {
          await saveNativeSession(token, result.user?.email || savedEmail, result.user).catch(() => {});
        }
      } catch {
        // A failed background refresh never closes a valid local session.
      } finally {
        inFlight = false;
      }
    };
    window.addEventListener("ifac:realtime-change", refreshUser);
    return () => window.removeEventListener("ifac:realtime-change", refreshUser);
  }, [token, savedEmail]);
  const [theme, setTheme] = useState(() => {
    try { const saved = window.localStorage.getItem("ifac_theme"); return ["light", "dark", "halloween", "christmas"].includes(saved) ? saved : "light"; }
    catch { return "light"; }
  });
  function toggleTheme() { setTheme(current => current === "dark" ? "light" : "dark"); }
  function selectDisplayTheme(nextTheme) { if (["light", "dark", "halloween", "christmas"].includes(nextTheme)) setTheme(nextTheme); }
  useEffect(() => {
    document.documentElement.dataset.ifacTheme = theme;
    document.documentElement.style.colorScheme = theme === "dark" || theme === "halloween" ? "dark" : "light";
    try { window.localStorage.setItem("ifac_theme", theme); } catch {}
  }, [theme]);
  const [adminView, setAdminView] = useState("general");
  const [workspaceRole, setWorkspaceRole] = useState("");
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("login");
  const [responsibleRole, setResponsibleRole] = useState("university_admin");
  const [professorApplications, setProfessorApplications] = useState([{ id: "request-1", universityId: "", facultyId: "", optionId: "", studyLevelId: "", courseId: "" }]);
  const [nextProfessorApplicationId, setNextProfessorApplicationId] = useState(2);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [universityId, setUniversityId] = useState("");
  const [facultyId, setFacultyId] = useState("");
  const [optionId, setOptionId] = useState("");
  const [studyLevelId, setStudyLevelId] = useState("");

  // Le catalogue est d'abord affiché depuis le cache local, puis synchronisé avec l'API.
  const [universities, setUniversities] = useState(() => readCatalogCache("/catalog/universities") ?? []);
  const [roleUniversities, setRoleUniversities] = useState(() => readCatalogCache("/catalog/role-universities") ?? []);
  const [faculties, setFaculties] = useState([]);
  const [options, setOptions] = useState([]);
  const [levels, setLevels] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(() => ({
    universities: readCatalogCache("/catalog/universities") === null,
    roleUniversities: readCatalogCache("/catalog/role-universities") === null,
    faculties: false,
    options: false,
    levels: false
  }));
  const [catalogErrors, setCatalogErrors] = useState({ universities: "", roleUniversities: "", faculties: "", options: "", levels: "" });

  const selectedUniversity = universities.find(x => String(x.id) === String(universityId));
  const selectedFaculty = faculties.find(x => String(x.id) === String(facultyId));
  const selectedOption = options.find(x => String(x.id) === String(optionId));

  async function loadCatalogList(kind, path, setter, { silent = false } = {}) {
    const cached = readCatalogCache(path);
    if (cached !== null) setter(cached);
    if (!silent && cached === null) setCatalogLoading(previous => ({ ...previous, [kind]: true }));
    setCatalogErrors(previous => ({ ...previous, [kind]: "" }));
    try {
      const result = await request(path);
      if (!Array.isArray(result?.data)) throw new Error("invalid_catalog_response");
      setter(result.data);
      writeCatalogCache(path, result.data);
      setCatalogErrors(previous => ({ ...previous, [kind]: "" }));
    } catch (error) {
      if (cached !== null) {
        // Cached data remains usable on weak or intermittent networks.
        setter(cached);
        setCatalogErrors(previous => ({ ...previous, [kind]: "" }));
      } else {
        setter([]);
        const message = error?.message === "network_unreachable" || error?.message === "network_timeout"
          ? "Connexion trop faible pour charger cette liste. Réessayez dès que le réseau revient."
          : "Le catalogue est temporairement indisponible. Réessayez dans quelques instants.";
        setCatalogErrors(previous => ({ ...previous, [kind]: message }));
      }
    } finally {
      if (!silent && cached === null) setCatalogLoading(previous => ({ ...previous, [kind]: false }));
    }
  }

  useEffect(() => {
    if (mode === "signup") {
      loadCatalogList("universities", "/catalog/universities", setUniversities);
    } else if (mode === "responsible") {
      loadCatalogList("roleUniversities", "/catalog/role-universities", setRoleUniversities);
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== "signup" && mode !== "responsible") return undefined;
    let inFlight = false;
    let lastRefreshAt = Date.now();
    const isEditing = () => {
      const active = document.activeElement;
      return Boolean(active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.closest("form")));
    };
    const refresh = async (force = false) => {
      if (inFlight || document.visibilityState === "hidden" || (!force && (isEditing() || Date.now() - lastRefreshAt < 300000))) return;
      inFlight = true;
      lastRefreshAt = Date.now();
      try {
        if (mode === "responsible") {
          await loadCatalogList("roleUniversities", "/catalog/role-universities", setRoleUniversities, { silent: true });
        } else {
          await loadCatalogList("universities", "/catalog/universities", setUniversities, { silent: true });
        }
      } finally { inFlight = false; }
    };
    const onFocus = () => window.setTimeout(() => refresh(false), 1200);
    const onVisibility = () => { if (document.visibilityState === "visible") window.setTimeout(() => refresh(false), 1200); };
    const onOnline = () => window.setTimeout(() => refresh(true), 800);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [mode]);

  useEffect(() => {
    setFacultyId("");
    setOptionId("");
    setStudyLevelId("");
    setFaculties([]);
    setOptions([]);
    setLevels([]);
    if (!universityId) return;
    loadCatalogList("faculties", `/catalog/faculties?universityId=${encodeURIComponent(universityId)}`, setFaculties);
  }, [universityId]);

  useEffect(() => {
    setOptionId("");
    setStudyLevelId("");
    setOptions([]);
    setLevels([]);
    if (!facultyId) return;
    loadCatalogList("options", `/catalog/options?facultyId=${encodeURIComponent(facultyId)}`, setOptions);
  }, [facultyId]);

  useEffect(() => {
    setStudyLevelId("");
    setLevels([]);
    if (!optionId) return;
    loadCatalogList("levels", `/catalog/levels?optionId=${encodeURIComponent(optionId)}`, setLevels);
  }, [optionId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (isNativeApp()) {
          const [storedToken, email, storedUser] = await Promise.all([getNativeSession(), getNativeSavedEmail(), getNativeSessionUser()]);
          if (!active) return;
          setSavedEmail(email);
          if (storedToken && storedUser) setUser(storedUser);
          if (storedToken) setToken(storedToken);
        } else {
          setToken(sessionStorage.getItem("ifac_token") || "");
        }
      } catch { /* Une absence de session native renvoie vers la connexion. */ }
      finally { if (active) setAuthReady(true); }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!token || isNativeApp()) return undefined;
    let active = true;
    let inFlight = false;
    const validateSession = async () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const result = await request("/auth/me", { token });
        if (!active) return;
        setUser(result.user);
        if (isNativeApp()) {
          await saveNativeSession(token, result.user?.email || savedEmail, result.user).catch(() => {});
        }
        setFeedback("");
      } catch (error) {
        // A timeout, offline device, or server error never invalidates a local session.
        // Only an explicit authentication rejection removes the secure session.
        if (error?.status === 401 || error?.status === 403) {
          if (isNativeApp()) await clearNativeSession().catch(() => {});
          else sessionStorage.removeItem("ifac_token");
          if (!active) return;
          setToken("");
          setUser(null);
          setFeedback("Votre session a expiré. Connectez-vous à nouveau.");
        } else if (active) {
          setFeedback("Mode hors connexion : votre espace et vos données enregistrées restent accessibles sur cet appareil.");
        }
      } finally {
        inFlight = false;
      }
    };
    void validateSession();
    window.addEventListener("online", validateSession);
    window.addEventListener("focus", validateSession);
    document.addEventListener("visibilitychange", validateSession);
    return () => {
      active = false;
      window.removeEventListener("online", validateSession);
      window.removeEventListener("focus", validateSession);
      document.removeEventListener("visibilitychange", validateSession);
    };
  }, [token, savedEmail]);

  const pendingRoleApplications = (user?.roleApplications || []).some(item => item.status === "pending");
  useEffect(() => {
    if (!token || !pendingRoleApplications || isNativeApp()) return undefined;
    let inFlight = false;
    const refreshStatus = async () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const result = await request("/auth/me", { token });
        setUser(result.user);
        if (isNativeApp()) {
          await saveNativeSession(token, result.user?.email || savedEmail, result.user).catch(() => {});
        }
      } catch {
        // Keep the current screen available; the next focus or interval retries.
      } finally {
        inFlight = false;
      }
    };
    refreshStatus();
    const timer = window.setInterval(refreshStatus, 60000);
    window.addEventListener("focus", refreshStatus);
    document.addEventListener("visibilitychange", refreshStatus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshStatus);
      document.removeEventListener("visibilitychange", refreshStatus);
    };
  }, [token, pendingRoleApplications]);

  useEffect(() => {
    if (!user) { setWorkspaceRole(""); return; }
    const roles = getAvailableWorkspaceRoles(user);
    setWorkspaceRole(resolveActiveWorkspaceRole(roles, "", user.role) || "");
  }, [user]);

  function updateProfessorApplication(id, value) {
    setProfessorApplications(rows => rows.map(row => row.id === id ? { ...value, id } : row));
  }

  function addProfessorApplication() {
    setProfessorApplications(rows => [...rows, { id: "request-" + nextProfessorApplicationId, universityId: "", facultyId: "", optionId: "", studyLevelId: "", courseId: "" }]);
    setNextProfessorApplicationId(value => value + 1);
  }

  async function submit(event) {
    event.preventDefault(); setBusy(true); setFeedback("");
    const form = new FormData(event.currentTarget);
    try {
      if (mode === "professor") {
        if (form.get("password") !== form.get("confirmPassword")) throw new Error("Les deux codes secrets ne correspondent pas.");
        const applications = professorApplications.map(({ universityId, facultyId, optionId, studyLevelId, courseId }) => ({
          universityId: Number(universityId), facultyId: Number(facultyId), optionId: Number(optionId),
          studyLevelId: Number(studyLevelId), courseId: Number(courseId)
        }));
        const result = await request("/auth/professor/register", { method: "POST", body: JSON.stringify({
          firstName: form.get("firstName"), lastName: form.get("lastName"), email: form.get("email"),
          password: form.get("password"), applications
        }) });
        setMode("login"); setFeedback(result.message || "Confirmez votre adresse e-mail. Votre demande sera examinée par le responsable du programme.");
      } else if (mode === "responsible") {
        if (form.get("password") !== form.get("confirmPassword")) throw new Error("Les deux mots de passe ne correspondent pas.");
        const result = await request("/auth/responsible/register", { method: "POST", body: JSON.stringify({
          firstName: form.get("firstName"), lastName: form.get("lastName"), email: form.get("email"),
          password: form.get("password"), role: responsibleRole, universityId: Number(universityId),
          facultyId: facultyId ? Number(facultyId) : null, optionId: optionId ? Number(optionId) : null,
          studyLevelId: studyLevelId ? Number(studyLevelId) : null
        }) });
        setMode("login"); setFeedback(result.message || "Confirmez votre adresse e-mail. Votre demande sera transmise à votre hiérarchie.");
      } else if (mode === "signup") {
        if (form.get("password") !== form.get("confirmPassword")) throw new Error("Les deux mots de passe ne correspondent pas.");
        const result = await request("/auth/register", { method: "POST", body: JSON.stringify({
          firstName: form.get("firstName"), lastName: form.get("lastName"), email: form.get("email"),
          password: form.get("password"), universityCode: selectedUniversity?.code, facultyCode: selectedFaculty?.code,
          optionCode: selectedOption?.code, studyLevelCode: levels.find(x => String(x.id) === String(studyLevelId))?.code
        }) });
        setMode("login"); setFeedback(result.message || "Consultez votre e-mail pour confirmer votre compte.");
      } else {
        const result = await request("/auth/login", { method: "POST", body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) });
        if (isNativeApp()) {
          await saveNativeSession(result.token, String(form.get("email") || "").trim(), result.user);
          setSavedEmail(String(form.get("email") || "").trim());
        } else {
          sessionStorage.setItem("ifac_token", result.token);
        }
        setToken(result.token); setUser(result.user); setFeedback("");
      }
    } catch (error) { setFeedback(error.message); } finally { setBusy(false); }
  }

  async function resetPassword() {
    const email = window.prompt("Entrez l’adresse e-mail de votre compte :");
    if (!email) return;
    setFeedback("");
    try { const r = await request("/auth/password-reset/request", { method: "POST", body: JSON.stringify({ email }) }); setFeedback(r.message); }
    catch (e) { setFeedback(e.message); }
  }

  async function logout() {
    try { await request("/auth/logout", { method: "POST", token }); } catch {}
    if (isNativeApp()) await clearNativeSession().catch(() => {});
    else sessionStorage.removeItem("ifac_token");
    setToken(""); setUser(null); setMode("login"); setAdminView("general"); setFeedback("Vous êtes déconnecté.");
  }

  async function refreshRoleStatus() {
    setBusy(true);
    try {
      const result = await request("/auth/me", { token });
      setUser(result.user);
      if (isNativeApp()) await saveNativeSession(token, result.user?.email || savedEmail, result.user).catch(() => {});
      setFeedback("");
    } catch (error) {
      setFeedback(error.message || "Impossible d’actualiser le statut de votre demande.");
    } finally {
      setBusy(false);
    }
  }

  const verifyParams = new URLSearchParams(window.location.search);
  const verifyHash = new URLSearchParams(window.location.hash.slice(1));
  const verifyToken = verifyParams.get("token");
  const verifyTokenHash = verifyParams.get("token_hash");
  const verifyType = verifyParams.get("type") || "email";
  const authAccessToken = verifyHash.get("access_token");
  useEffect(() => {
    if (window.location.pathname !== "/verify-email") return;
    const payload = verifyTokenHash
      ? { tokenHash: verifyTokenHash, type: verifyType }
      : authAccessToken
        ? { accessToken: authAccessToken }
        : verifyToken
          ? { token: verifyToken }
          : null;
    if (!payload) {
      setFeedback("Le lien de confirmation est incomplet ou expiré. Demandez un nouvel e-mail de confirmation.");
      return;
    }
    setBusy(true);
    request("/auth/verify-email", { method: "POST", body: JSON.stringify(payload) })
      .then(async result => {
        if (result.token && result.user) {
          if (isNativeApp()) await saveNativeSession(result.token, result.user.email, result.user);
          else sessionStorage.setItem("ifac_token", result.token);
          setToken(result.token);
          setUser(result.user);
          setFeedback("");
        } else {
          setMode("login");
          setFeedback(result.message || "Adresse e-mail confirmée. Connectez-vous pour accéder à votre espace.");
        }
        window.history.replaceState({}, "", "/");
      })
      .catch(error => {
        setFeedback(error.message || "La confirmation n’a pas abouti. Demandez un nouveau lien.");
        window.history.replaceState({}, "", "/");
      })
      .finally(() => setBusy(false));
  }, [verifyToken, verifyTokenHash, verifyType, authAccessToken]);

  if (!authReady) return <main className="identity-splash"><div className="identity-splash-content"><img src="/ifac-logo.svg" alt="Emblème iFac Université" className="identity-splash-logo" /><p className="identity-splash-caption">Ouverture de votre espace…</p></div></main>;

  if (token && user) {
    const rawRoles = getAvailableWorkspaceRoles(user);
    if (user.baseRole === "applicant" && rawRoles.length === 0) {
      const applications = user.roleApplications || [];
      const hasPendingApplications = applications.some(item => item.status === "pending");
      const hasBlockedApplications = applications.some(item => item.status === "blocked");
      const roleLabels = { professor: "Professeur", university_admin: "Responsable d’université", faculty_manager: "Responsable de faculté", program_manager: "Responsable de programme" };
      return <main className="identity-splash"><div className="identity-splash-content"><img src="/ifac-logo.svg" alt="Emblème iFac Université" className="identity-splash-logo" /><p className="identity-splash-kicker">VÉRIFICATION UNIVERSITAIRE</p><h1>{hasPendingApplications ? <>Demande <span>en cours</span></> : hasBlockedApplications ? <>Accès <span>suspendu</span></> : <>Demande <span>terminée</span></>}</h1><p className="identity-splash-caption">{hasPendingApplications ? "Votre compte est créé. L’accès à votre espace sera ouvert après validation de votre demande par l’autorité compétente." : hasBlockedApplications ? "Votre affectation est conservée, mais l’université ou le périmètre académique associé est désactivé. Contactez l’administration compétente pour rétablir l’accès." : "Votre demande a été refusée ou votre accès a été retiré. Contactez l’administration de votre université pour demander une révision."}</p><div style={{maxWidth:440,margin:"20px auto",padding:16,border:"1px solid #5b4a16",borderRadius:10,textAlign:"left",background:"#181818"}}>{applications.length ? applications.map(item => <p key={item.assignmentId} style={{margin:"8px 0",fontSize:12,color:"#f1f1f1"}}><strong>{roleLabels[item.role] || item.role}</strong> — {item.status === "pending" ? "En attente de validation" : item.status === "blocked" ? "Accès suspendu : établissement ou parcours inactif" : "Demande refusée ou accès retiré"}<br/><span style={{color:"#b9b9b9"}}>{[item.courseName,item.universityName,item.facultyName,item.optionName,item.studyLevelLabel].filter(Boolean).join(" · ")}</span></p>) : <p style={{fontSize:12,color:"#ddd"}}>Aucune demande en attente n’est associée à ce compte. Contactez l’administration iFac.</p>}</div><button className="submit-button" type="button" disabled={busy} onClick={refreshRoleStatus}>{busy ? "Actualisation…" : "Actualiser mon statut"}</button><button className="submit-button" type="button" onClick={logout}>Retour à la connexion</button>{feedback && <p className="form-feedback" role="status">{feedback}</p>}</div></main>;
    }
    const roles = rawRoles;
    const activeRole = resolveActiveWorkspaceRole(roles, workspaceRole, user.role);
    if (!activeRole || !getWorkspacePortal(activeRole)) {
      return <main className="identity-splash"><div className="identity-splash-content"><img src="/ifac-logo.svg" alt="Emblème iFac Université" className="identity-splash-logo" /><h1>Accès non autorisé</h1><p className="identity-splash-caption">Aucun espace actif reconnu n’est associé à ce compte. Contactez l’administration iFac.</p><button className="submit-button" type="button" onClick={logout}>Déconnexion</button></div></main>;
    }
    const workspaceUser = { ...user, role: activeRole };
    const studentAdminUser = { ...user, role: user.baseRole === "admin" ? "admin" : (user.baseRole || activeRole) };
    const labels = {
      admin: "Administrateur général", admin_general: "Administrateur général",
      university_admin: "Responsable d’université", faculty_manager: "Responsable de faculté",
      program_manager: "Responsable de programme", professor: "Professeur",
      student: "Étudiant", delegate: "Délégué"
    };
    let workspace;
    if (activeRole === "admin" || activeRole === "admin_general") {
      workspace = adminView === "general"
        ? <GeneralAdminShell theme={theme} onToggleTheme={toggleTheme} token={token} user={workspaceUser} onLogout={logout} request={request} onOpenAcademicAdmin={user.baseRole === "admin" ? () => setAdminView("academic") : undefined} />
        : <StudentShell theme={theme} onToggleTheme={toggleTheme} onSelectDisplayTheme={selectDisplayTheme} token={token} user={studentAdminUser} onLogout={logout} request={request} onOpenGeneralAdmin={() => setAdminView("general")} />;
    } else if (activeRole === "university_admin") workspace = <UniversityAdminShell theme={theme} onToggleTheme={toggleTheme} token={token} user={workspaceUser} onLogout={logout} request={request} />;
    else if (activeRole === "faculty_manager") workspace = <FacultyManagerShell theme={theme} onToggleTheme={toggleTheme} token={token} user={workspaceUser} onLogout={logout} request={request} />;
    else if (activeRole === "program_manager") workspace = <ProgramManagerShell theme={theme} onToggleTheme={toggleTheme} token={token} user={workspaceUser} onLogout={logout} request={request} />;
    else if (activeRole === "professor") workspace = <ProfessorShell theme={theme} onToggleTheme={toggleTheme} token={token} user={workspaceUser} onLogout={logout} request={request} />;
    else if (activeRole === "student" || activeRole === "delegate") workspace = <StudentShell theme={theme} onToggleTheme={toggleTheme} onSelectDisplayTheme={selectDisplayTheme} token={token} user={workspaceUser} onLogout={logout} request={request} />;
    else return <main className="identity-splash"><div className="identity-splash-content"><img src="/ifac-logo.svg" alt="Emblème iFac Université" className="identity-splash-logo" /><h1>Accès non autorisé</h1><p className="identity-splash-caption">Cet espace n’est pas disponible pour le rôle associé à ce compte.</p><button className="submit-button" type="button" onClick={logout}>Déconnexion</button></div></main>;
    return <div className="ifac-workspace-root">
      {roles.length > 1 && <div style={{display:"flex",justifyContent:"flex-end",alignItems:"center",gap:10,padding:"8px 16px",background:"#171717",color:"#fff",fontSize:12}}>
        <label htmlFor="ifac-workspace-select">Changer d’espace</label>
        <select id="ifac-workspace-select" value={activeRole} onChange={event => {setWorkspaceRole(event.target.value);setAdminView("general");}} style={{maxWidth:260,padding:"7px 10px",borderRadius:7,border:"1px solid #777",background:"#fff",color:"#171717"}}>
          {roles.map(role => <option key={role} value={role}>{labels[role] || role}</option>)}
        </select>
      </div>}
      <PlatformAnnouncementFeed token={token} />
      {workspace}
    </div>;
  }

  return <main className="page-shell">
    <header className="topbar"><a className="brand" href="/"><img className="brand-logo" src="/ifac-logo.svg" alt="" /><span>iFac <span className="brand-light">universite</span></span></a><button type="button" className="top-login-button" onClick={() => { setMode("login"); setFeedback(""); document.getElementById("auth-card")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Connexion <span aria-hidden="true">→</span></button></header>
    <section className="auth-layout" aria-label="Connexion et inscription">
      <section className="form-panel" id="auth-card"><div className="form-inner"><div className="form-heading"><p className="eyebrow">iFAC UNIVERSITE</p><h2>{mode === "signup" ? "Créer votre compte" : mode === "professor" ? "Créer un compte professeur" : mode === "responsible" ? "Créer un compte responsable" : "Se connecter"}</h2><p>{mode === "signup" ? "Choisissez votre parcours universitaire." : mode === "professor" ? "Déposez plusieurs demandes de cours, même dans des universités et facultés différentes. Chaque demande sera validée séparément." : mode === "responsible" ? "Pour une nouvelle université, commencez par Responsable d’université. Après validation, vous pourrez configurer les facultés, options et niveaux." : "Accédez à votre espace universitaire."}</p></div>
        <div className="auth-tabs"><button type="button" className={mode === "signup" ? "auth-tab active" : "auth-tab"} onClick={() => {setMode("signup");setFeedback("");}}>Inscription étudiant</button><button type="button" className={mode === "professor" ? "auth-tab active" : "auth-tab"} onClick={() => {setMode("professor");setFeedback("");}}>Espace professeur</button><button type="button" className={mode === "responsible" ? "auth-tab active" : "auth-tab"} onClick={() => {setMode("responsible");setFeedback("");}}>Espace responsables</button><button type="button" className={mode === "login" ? "auth-tab active" : "auth-tab"} onClick={() => {setMode("login");setFeedback("");}}>Connexion</button></div>
        <form className="auth-form" onSubmit={submit}>
          {(mode === "signup" || mode === "professor" || mode === "responsible") && <div className="field-row"><Field label="Nom"><input name="lastName" required maxLength="100" autoComplete="family-name" /></Field><Field label="Prénom"><input name="firstName" required maxLength="100" autoComplete="given-name" /></Field></div>}
          {mode === "signup" && universities.length === 0 && !catalogLoading.universities && !catalogErrors.universities && <p className="form-footer">Aucun établissement n’a encore ouvert les inscriptions étudiantes. L’administration doit d’abord nommer un responsable d’université, faire configurer un parcours actif (faculté, option et niveau), puis ouvrir les inscriptions.</p>}
          {mode === "signup" && <>
          <Field label="Université"><select required value={universityId} onChange={e => setUniversityId(e.target.value)}><option value="">{catalogLoading.universities ? "Chargement des universités…" : "Choisir l’université"}</option>{universities.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{catalogErrors.universities && <small className="form-feedback" role="status">{catalogErrors.universities}</small>}</Field>
          <Field label="Faculté / école"><select required value={facultyId} onChange={e => setFacultyId(e.target.value)} disabled={!universityId}><option value="">{catalogLoading.faculties ? "Chargement des facultés…" : !universityId ? "Choisir la faculté" : faculties.length ? "Choisir la faculté" : "Aucune faculté active configurée"}</option>{faculties.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{catalogErrors.faculties && <small className="form-feedback" role="status">{catalogErrors.faculties}</small>}</Field>
          <Field label="Option"><select required value={optionId} onChange={e => setOptionId(e.target.value)} disabled={!facultyId}><option value="">{catalogLoading.options ? "Chargement des options…" : !facultyId ? "Choisir l’option" : options.length ? "Choisir l’option" : "Aucune option active configurée"}</option>{options.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{catalogErrors.options && <small className="form-feedback" role="status">{catalogErrors.options}</small>}</Field>
          <Field label="Niveau"><select required value={studyLevelId} onChange={e => setStudyLevelId(e.target.value)} disabled={!optionId}><option value="">{catalogLoading.levels ? "Chargement des niveaux…" : !optionId ? "Choisir le niveau" : levels.length ? "Choisir le niveau" : "Aucun niveau actif configuré"}</option>{levels.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>{catalogErrors.levels && <small className="form-feedback" role="status">{catalogErrors.levels}</small>}</Field></>}
          {mode === "professor" && <div className="registration-requests">
            {professorApplications.map((item,index) => <AcademicCourseRequestFields key={item.id} request={request} value={item} onChange={value => updateProfessorApplication(item.id,value)} heading={"Demande de cours " + (index + 1)} removable={professorApplications.length > 1} onRemove={() => setProfessorApplications(rows => rows.filter(row => row.id !== item.id))} />)}
            <button type="button" className="add-request-button" disabled={professorApplications.length >= 20} onClick={addProfessorApplication}>{professorApplications.length >= 20 ? "Limite de 20 demandes atteinte" : "+ Ajouter une autre demande de cours"}</button>
            <p className="request-help">Chaque cours sera transmis au responsable de son programme. Une approbation ne valide pas les autres demandes.</p>
          </div>}
          {mode === "responsible" && <>
            <Field label="Responsabilité demandée"><select required value={responsibleRole} onChange={e => setResponsibleRole(e.target.value)}><option value="university_admin">Responsable d’université</option><option value="faculty_manager">Responsable de faculté</option><option value="program_manager">Responsable de programme / option</option></select></Field>
            {responsibleRole === "university_admin" && <p className="form-footer">Aucune faculté ni option n’est nécessaire pour cette première demande. L’administration générale validera votre accès à l’université.</p>}
            {responsibleRole === "faculty_manager" && universityId && !catalogLoading.faculties && faculties.length === 0 && <p className="form-footer">Aucune faculté active n’est encore configurée. La première étape est la nomination d’un responsable d’université, qui pourra créer les facultés.</p>}
            {responsibleRole === "program_manager" && facultyId && !catalogLoading.options && options.length === 0 && <p className="form-footer">Aucun programme actif n’est encore configuré dans cette faculté. Le responsable d’université doit d’abord créer les options.</p>}
            <Field label="Université d’exercice"><select required value={universityId} onChange={e => setUniversityId(e.target.value)}><option value="">{catalogLoading.roleUniversities ? "Chargement des établissements actifs…" : "Choisir l’université"}</option>{roleUniversities.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{catalogErrors.roleUniversities && <small className="form-feedback" role="status">{catalogErrors.roleUniversities}</small>}</Field>
            {responsibleRole !== "university_admin" && <Field label="Faculté / école"><select required value={facultyId} onChange={e => setFacultyId(e.target.value)} disabled={!universityId}><option value="">{catalogLoading.faculties ? "Chargement des facultés…" : faculties.length ? "Choisir la faculté" : "Aucune faculté active configurée"}</option>{faculties.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{catalogErrors.faculties && <small className="form-feedback" role="status">{catalogErrors.faculties}</small>}</Field>}
            {responsibleRole === "program_manager" && <><Field label="Programme / option"><select required value={optionId} onChange={e => setOptionId(e.target.value)} disabled={!facultyId}><option value="">{catalogLoading.options ? "Chargement des options…" : options.length ? "Choisir le programme" : "Aucune option active configurée"}</option>{options.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{catalogErrors.options && <small className="form-feedback" role="status">{catalogErrors.options}</small>}</Field><Field label="Niveau (facultatif)"><select value={studyLevelId} onChange={e => setStudyLevelId(e.target.value)} disabled={!optionId}><option value="">{catalogLoading.levels ? "Chargement des niveaux…" : "Tous les niveaux du programme"}</option>{levels.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>{catalogErrors.levels && <small className="form-feedback" role="status">{catalogErrors.levels}</small>}</Field></>}
          </>}
        <Field label="Adresse e-mail"><input key={savedEmail} name="email" type="email" required autoComplete="email" defaultValue={isNativeApp() ? savedEmail : ""} placeholder="vous@exemple.com" /></Field>
          <Field label="Mot de passe"><div className="password-wrap"><input name="password" type={showPassword ? "text" : "password"} required minLength="10" maxLength="128" autoComplete={mode === "login" ? "current-password" : "new-password"} /><button className="password-toggle" type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}>{showPassword ? "Masquer" : "Voir"}</button></div></Field>
          {(mode === "signup" || mode === "professor" || mode === "responsible") && <Field label={mode === "professor" ? "Confirmer le code secret" : "Confirmer le mot de passe"}><div className="password-wrap"><input name="confirmPassword" type={showConfirmPassword ? "text" : "password"} required minLength="10" maxLength="128" autoComplete="new-password" /><button className="password-toggle" type="button" onClick={() => setShowConfirmPassword(v => !v)} aria-label={showConfirmPassword ? "Masquer la confirmation" : "Afficher la confirmation"}>{showConfirmPassword ? "Masquer" : "Voir"}</button></div></Field>}
          {mode === "login" && <div className="forgot-row"><button type="button" onClick={resetPassword}>Mot de passe oublié ?</button></div>}
          <button className="submit-button" type="submit" disabled={busy}>{busy ? "Veuillez patienter…" : mode === "signup" ? "Créer mon compte →" : mode === "professor" ? "Envoyer ma demande de professeur →" : mode === "responsible" ? "Envoyer ma demande →" : "Se connecter →"}</button>
          {feedback && <p className="form-feedback" role="status">{feedback}</p>}
          <p className="form-footer">Protégez votre compte en utilisant un mot de passe unique.</p>
        </form>
      </div></section>
    </section>
    <footer className="site-footer"><span>iFac universite</span><span>Votre espace pour mieux réussir à l’université.</span></footer>
  </main>;
}
