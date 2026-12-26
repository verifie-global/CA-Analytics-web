import { isCompanyAdmin, permits } from "./permissions";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  assignCompanyUserAgents,
  createCompanyUser,
  fetchCompanyAgents,
  fetchCompanyUsers,
  resetCompanyUserPassword,
  updateCompanyUser,
  updateCompanyUserStatus,
} from "./api";
import type { AppSettings, CompanyAgent, CompanyUser, LocaleCode } from "./types";
import { getIntlLocale, useI18n } from "./i18n";
import "./userManagement.css";
import { Invitations } from "./Invitations";

type Props = {
  inbox?: boolean;
  openInvitations?: () => void;
  settings: AppSettings;
  onUnauthorized: () => void;
};

type Editor = {
  mode: "create" | "edit";
  user: CompanyUser | null;
  name: string;
  email: string;
  role: "Admin" | "User";
  password: string;
  agentIds: number[];
  preferredLocale: LocaleCode;
};

const emptyEditor = (preferredLocale: LocaleCode): Editor => ({
  mode: "create", user: null, name: "", email: "", role: "User", password: "", agentIds: [],
  preferredLocale,
});

const formatDate = (value?: string | null) => {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const locale = getIntlLocale();
  return <time dateTime={date.toISOString()}>
    {date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" })}
    <small>{date.toLocaleTimeString(locale, { timeStyle: "short" })}</small>
  </time>;
};

export function UserManagementPage({ settings, onUnauthorized, inbox=false, openInvitations }: Props) {
  const { locale, options, enumLabel, t } = useI18n();
  const onUnauthorizedRef = useRef(onUnauthorized);
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [agents, setAgents] = useState<CompanyAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [agentSearch, setAgentSearch] = useState("");
  const [passwordUser, setPasswordUser] = useState<CompanyUser | null>(null);
  const [newPassword, setNewPassword] = useState("");

  useEffect(() => {
    onUnauthorizedRef.current = onUnauthorized;
  }, [onUnauthorized]);

  const handleError = useCallback((caught: unknown, fallback: string) => {
    const status = caught && typeof caught === "object" && "status" in caught
      ? (caught as { status?: number }).status : undefined;
    if (status === 401) {
      onUnauthorizedRef.current();
      return;
    }
    setError(status === 403 ? "Permission denied. Administrator access is required." :
      caught instanceof Error ? caught.message : fallback);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextUsers, nextAgents] = await Promise.all([
        fetchCompanyUsers(settings), isCompanyAdmin(settings) ? fetchCompanyAgents(settings) : [],
      ]);
      setUsers(nextUsers);
      setAgents(nextAgents.filter((agent) => agent.id > 0));
    } catch (caught) {
      handleError(caught, "Unable to load users.");
    } finally {
      setLoading(false);
    }
  }, [handleError, settings]);

  useEffect(() => { if(!inbox) void load(); }, [load,inbox]);

  const admin = isCompanyAdmin(settings);

  const [compose,setCompose]=useState(false);
  const canWrite = permits(settings, "users", "write");
  const currentUserId = String(settings.userId ?? "");
  const openEdit = (user: CompanyUser) => {
    setEditor({
      mode: "edit", user, name: user.name, email: user.email, role: user.role, password: "",
      agentIds: user.assignedAgents.map((agent) => agent.id),
      preferredLocale: user.preferredLocale,
    });
    setAgentSearch("");
  };

  const submitEditor = async (event: FormEvent) => {
    event.preventDefault();
    if (!editor || !canWrite) return;
    setError("");
    setSuccess("");
    if (!editor.name.trim() || (editor.mode === "create" && !editor.email.trim())) {
      setError("Name and email are required.");
      return;
    }
    if (editor.mode === "create" && editor.password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }
    if (editor.user && String(editor.user.id) === currentUserId && editor.role !== "Admin") {
      setError("You cannot remove your own Admin role.");
      return;
    }
    setSaving(true);
    try {
      if (editor.mode === "create") {
        const created = await createCompanyUser(settings, {
          name: editor.name.trim(), email: editor.email.trim(), role: editor.role,
          password: editor.password,
          preferredLocale: editor.preferredLocale,
        });
        let createdId = Number(created.id);
        if (!(createdId > 0) && editor.role === "User") {
          const refreshedUsers = await fetchCompanyUsers(settings);
          createdId = refreshedUsers.find(
            (user) => user.email.toLowerCase() === editor.email.trim().toLowerCase(),
          )?.id ?? 0;
        }
        if (admin && editor.role === "User" && createdId > 0) {
          await assignCompanyUserAgents(settings, createdId, editor.agentIds);
        }
      } else if (editor.user) {
        await updateCompanyUser(settings, editor.user.id, {
          name: editor.name.trim(), role: editor.role,
          preferredLocale: editor.preferredLocale,
        });
        if (admin && editor.role === "User") {
          await assignCompanyUserAgents(settings, editor.user.id, editor.agentIds);
        }
      }
      setSuccess(t(editor.mode === "create" ? "User created successfully." : "User updated successfully."));
      setEditor(null);
      await load();
    } catch (caught) {
      handleError(caught, "Unable to save user.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (user: CompanyUser) => {
    if (String(user.id) === currentUserId && user.isActive) return;
    if (user.isActive && !window.confirm(t("Deactivate {{user}}?", { user: user.name || user.email }))) return;
    setError(""); setSuccess("");
    try {
      await updateCompanyUserStatus(settings, user.id, !user.isActive);
      setSuccess(t(user.isActive ? "User deactivated successfully." : "User activated successfully."));
      await load();
    } catch (caught) { handleError(caught, "Unable to update user status."); }
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!passwordUser) return;
    if (newPassword.length < 8) { setError("Password must contain at least 8 characters."); return; }
    setSaving(true); setError("");
    try {
      await resetCompanyUserPassword(settings, passwordUser.id, newPassword);
      setSuccess("Password reset successfully.");
      setPasswordUser(null); setNewPassword("");
    } catch (caught) { handleError(caught, "Unable to reset password."); }
    finally { setSaving(false); }
  };

  const visibleAgents = agents.filter((agent) =>
    `${agent.name} ${agent.externalId ?? ""}`.toLowerCase().includes(agentSearch.toLowerCase()));

  return (
    <section className="panel user-management">
      <div className="section-heading user-management-heading">
        {inbox ? <div data-i18n-skip>
          <h1>{locale==="hy"?"Հրավերներ":locale==="ru"?"Приглашения":"Invitations"}</h1>
          <p>{locale==="hy"?"Հետևեք հրավերների կարգավիճակին և կառավարեք մուտքը։":locale==="ru"?"Проверяйте статус приглашений и управляйте доступом.":"Track delivery, resend invitations, and revoke pending links."}</p>
        </div> : <div><h1>User Management</h1><p>Create users, control access, and assign visible agents.</p></div>}
        {canWrite && <div className="iv-tools">
          {!inbox && <button type="button" className="secondary-button iv-create" onClick={()=>setEditor(emptyEditor(locale))}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1a6.5 6.5 0 0 1 13 0v1M19 8v6m-3-3h6"/></svg>
            {t("Create user")}
          </button>}
          {admin && <button type="button" onClick={()=>setCompose(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4.5" width="20" height="15" rx="3"/><path d="m3 6 9 7 9-7"/></svg>
            {locale==="hy"?"Հրավիրել օգտատեր":locale==="ru"?"Пригласить пользователя":"Invite user"}
          </button>}
        </div>}
      </div>
      {admin && (inbox || compose) && <Invitations key={JSON.stringify([settings.baseUrl,settings.companyId,settings.userId])} settings={settings} composing={compose} close={(sent)=>{setCompose(false);if(sent&&!inbox)openInvitations?.()}}/>}
      {(!admin || !inbox) && <>
      <div className="assignment-notice" role="note">
        Users with no assigned agents cannot see any call data. Admin users automatically have unrestricted access.
      </div>
      {error ? <div className="form-message error-message" role="alert">{error}</div> : null}
      {success ? <div className="form-message success-message" role="status">{success}</div> : null}
      {loading ? <div className="empty-state"><p>Loading users…</p></div> :
        users.length === 0 ? <div className="empty-state"><h3>No users found</h3><p>Create the first user for this company.</p></div> :
        <div className="user-table-wrap">
          <table className="user-directory">
            <thead>
              <tr>
                <th scope="col" className="user-identity">User</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Language</th>
                <th scope="col" className="user-agents">Assigned agents</th>
                <th scope="col">Created</th>
                <th scope="col">Last login</th>
                {canWrite && <th scope="col" className="user-controls">Actions</th>}
              </tr>
            </thead>
            <tbody>{users.map((user) => {
              const isSelf = String(user.id) === currentUserId;
              const canEdit = admin || (!isSelf && user.role !== "Admin");
              const statusAction = t(user.isActive ? "Deactivate" : "Activate");
              const name = user.name.trim();
              return <tr key={user.id}>
                <td className="user-identity">
                  <div className="user-name">
                    <span data-i18n-skip>{name || user.email || "—"}</span>{" "}
                    {isSelf && <small className="self-label">You</small>}
                  </div>
                  {name && user.email && <small className="user-email" data-i18n-skip>{user.email}</small>}
                </td>
                <td data-label={t("Role")}>{enumLabel("role", user.role)}</td>
                <td data-label={t("Status")}>
                  <span className={`status-badge ${user.isActive ? "status-active" : "status-inactive"}`}>
                    {enumLabel("status", user.isActive ? "active" : "inactive")}
                  </span>
                </td>
                <td data-label={t("Language")}>{options.supportedLocales.find((option) => option.code === user.preferredLocale)?.nativeName ?? "English"}</td>
                <td data-label={t("Assigned agents")} className="user-agents">
                  {user.role === "Admin" ? "All agents" : user.assignedAgents.length
                    ? <span data-i18n-skip>{user.assignedAgents.map((agent) => agent.name).join(", ")}</span> : "None"}
                </td>
                <td data-label={t("Created")}>{formatDate(user.createdUtc)}</td>
                <td data-label={t("Last login")}>{formatDate(user.lastLoginUtc)}</td>
                {canWrite && <td className="user-controls">
                  {canEdit && <div className="user-actions">
                    <button type="button" className="secondary-button" aria-label={t("Edit")} title={t("Edit")} onClick={() => openEdit(user)}>
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
                      </svg>
                    </button>
                    {admin && <button type="button" className="secondary-button" aria-label={t("Reset password")}
                      title={t("Reset password")} onClick={() => { setPasswordUser(user); setNewPassword(""); }}>
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="7.5" cy="14" r="5" /><path d="m11 10.5 8-8M16 5.5l3 3m0-6 2.5 2.5" />
                      </svg>
                    </button>}
                    <button type="button" className={`secondary-button ${user.isActive ? "user-deactivate" : "user-activate"}`}
                      disabled={isSelf && user.isActive} aria-label={statusAction}
                      title={isSelf && user.isActive ? t("You cannot deactivate yourself") : statusAction}
                      onClick={() => void toggleStatus(user)}>
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M12 3v9m-5.5-6a8.5 8.5 0 1 0 11 0" />
                      </svg>
                    </button>
                  </div>}
                </td>}
              </tr>;
            })}</tbody>
          </table>
        </div>}

      </>}
      {editor ? <div className="modal-backdrop" role="presentation">
        <section className="modal-card user-modal" role="dialog" aria-modal="true" aria-labelledby="user-editor-title">
          <div className="modal-heading"><h2 id="user-editor-title">{editor.mode === "create" ? "Create user" : "Edit user"}</h2><button type="button" className="modal-close" onClick={() => setEditor(null)} aria-label="Close">×</button></div>
          <form className="grid-form" onSubmit={submitEditor}>
            <label>Name<input value={editor.name} onChange={(e) => setEditor({ ...editor, name: e.target.value })} required /></label>
            <label>Email<input type="email" value={editor.email} onChange={(e) => setEditor({ ...editor, email: e.target.value })} disabled={editor.mode === "edit"} required /></label>
            {admin && <label>Role<select value={editor.role} onChange={(e) => setEditor({ ...editor, role: e.target.value as "Admin" | "User" })}><option value="User">User</option><option value="Admin">Admin</option></select></label>}
            <label>Language<select value={editor.preferredLocale} onChange={(e) => setEditor({ ...editor, preferredLocale: e.target.value as LocaleCode })}>{options.supportedLocales.map((option) => <option key={option.code} value={option.code}>{option.nativeName}</option>)}</select></label>
            {editor.mode === "create" ? <label>Password<input type="password" minLength={8} value={editor.password} onChange={(e) => setEditor({ ...editor, password: e.target.value })} required /><small>At least 8 characters</small></label> : null}
            {!admin ? null : editor.role === "User" ? <fieldset className="agent-picker full-width"><legend>Assigned agents</legend>
              <input type="search" placeholder="Search agents" aria-label="Search agents" value={agentSearch} onChange={(e) => setAgentSearch(e.target.value)} />
              <div className="agent-options">{visibleAgents.length ? visibleAgents.map((agent) => <label key={agent.id}><input type="checkbox" checked={editor.agentIds.includes(agent.id)} onChange={(e) => setEditor({ ...editor, agentIds: e.target.checked ? [...editor.agentIds, agent.id] : editor.agentIds.filter((id) => id !== agent.id) })} /><span>{agent.name}{agent.externalId ? ` — ${agent.externalId}` : ""}</span></label>) : <p>No matching agents.</p>}</div>
              <small>No assigned agents means this user cannot see call data.</small>
            </fieldset> : <div className="assignment-notice full-width">Admins have unrestricted access to all agents.</div>}
            <div className="modal-actions full-width"><button type="button" className="secondary-button" onClick={() => setEditor(null)}>Cancel</button><button type="submit" disabled={saving}>{saving ? "Saving…" : "Save user"}</button></div>
          </form>
        </section>
      </div> : null}

      {passwordUser ? <div className="modal-backdrop" role="presentation"><section className="modal-card user-modal" role="dialog" aria-modal="true" aria-labelledby="password-title">
        <div className="modal-heading"><h2 id="password-title">Reset password</h2><button type="button" className="modal-close" onClick={() => setPasswordUser(null)} aria-label="Close">×</button></div>
        <form className="grid-form" onSubmit={submitPassword}><label className="full-width">New password for {passwordUser.name}<input type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required /><small>At least 8 characters</small></label>
          <div className="modal-actions full-width"><button type="button" className="secondary-button" onClick={() => setPasswordUser(null)}>Cancel</button><button type="submit" disabled={saving}>{saving ? "Resetting…" : "Reset password"}</button></div>
        </form></section></div> : null}
    </section>
  );
}
