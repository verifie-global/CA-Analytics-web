import { isCompanyAdmin, permits } from "./permissions";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getGroups, type AccessGroup } from "./accessGroupsApi";
import { groupMessages } from "./groupMessages";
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
  onOwnEmailChanged: (email: string) => void;
};

type Editor = {
  mode: "create" | "edit";
  user: CompanyUser | null;
  role: CompanyUser["role"];
  name: string;
  email: string;
  groupIds: string[];
  previousGroupIds: string[];
  password: string;
  agentIds: number[];
  preferredLocale: LocaleCode;
};

const emptyEditor = (preferredLocale: LocaleCode): Editor => ({
  mode: "create", user: null, role: "User", name: "", email: "", groupIds: [], previousGroupIds: [], password: "", agentIds: [],
  preferredLocale,
});

const selectionChanged = <T,>(current: T[], previous: T[]) =>
  current.length !== previous.length || current.some(id => !previous.includes(id));

function openUserDialog(dialog: HTMLDialogElement | null) {
  if (!dialog || dialog.open) return;
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
}

const updateSelection = <T,>(values: T[], id: T, checked: boolean) =>
  checked ? [...values, id] : values.filter(value => value !== id);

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

export function UserManagementPage({ settings, onUnauthorized, onOwnEmailChanged, inbox=false, openInvitations }: Props) {
  const { locale, options, enumLabel, t } = useI18n();
  const { text } = groupMessages(locale);
  const admin = isCompanyAdmin(settings);
  const canReadGroups = permits(settings, "users.groups");
  const onUnauthorizedRef = useRef(onUnauthorized);
  const pendingLoad = useRef<AbortController | null>(null);
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [agents, setAgents] = useState<CompanyAgent[]>([]);
  const [groups, setGroups] = useState<AccessGroup[] | null>(null);
  const [canDelegateSettings, setCanDelegateSettings] = useState(false);
  const memberships = useMemo(() => {
    const byUser = new Map<number, AccessGroup[]>();
    for (const group of groups ?? []) {
      for (const id of group.userIds) {
        if (!byUser.has(id)) byUser.set(id, []);
        byUser.get(id)!.push(group);
      }
    }
    return byUser;
  }, [groups]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const creatingAdmin = admin && editor?.mode === "create" && editor.role === "Admin";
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
    pendingLoad.current?.abort();
    const controller = new AbortController();
    pendingLoad.current = controller;
    setLoading(true);
    setGroups(null);
    setError("");
    try {
      const [nextUsers, nextAgents, directory] = await Promise.all([
        fetchCompanyUsers(settings), admin ? fetchCompanyAgents(settings) : [],
        canReadGroups ? getGroups(settings, controller.signal).catch(caught => {
          if (caught?.status === 401) throw caught;
          return null;
        }) : null,
      ]);
      if (controller.signal.aborted) return;
      const directoryAgents = new Map(nextAgents.map(agent => [agent.id, agent]));
      setUsers(nextUsers.map(user => ({
        ...user, assignedAgents: user.assignedAgents.map(agent => directoryAgents.get(agent.id) ?? agent),
      })));
      setAgents(nextAgents.filter((agent) => agent.id > 0));
      setCanDelegateSettings(directory?.canDelegateSettings === true);
      if (directory?.groups.every(group => Array.isArray(group.userIds))) setGroups(directory.groups);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setUsers([]);
      handleError(caught, "Unable to load users.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [admin, canReadGroups, handleError, settings]);

  useEffect(() => {
    if (!inbox) void load();
    return () => pendingLoad.current?.abort();
  }, [load, inbox]);

  const [compose,setCompose]=useState(false);
  const canWrite = permits(settings, "users", "write");
  const currentUserId = String(settings.userId ?? "");
  const emailChanged = admin && editor?.user != null &&
    editor.email.trim().toLowerCase() !== editor.user.email.toLowerCase();
  const changingOwnEmail = emailChanged && String(editor.user?.id) === currentUserId;
  const nameRequired = editor?.mode === "create" || Boolean(editor?.user?.name.trim());
  const openEdit = (user: CompanyUser) => {
    const groupIds = memberships.get(user.id)?.map(group => group.id) ?? [];
    setError("");
    setEditor({
      mode: "edit", user, role: user.role, name: user.name, email: user.email, password: "",
      groupIds, previousGroupIds: groupIds,
      agentIds: user.assignedAgents.map((agent) => agent.id),
      preferredLocale: user.preferredLocale,
    });
    setAgentSearch("");
  };

  const submitEditor = async (event: FormEvent) => {
    event.preventDefault();
    if (!editor || !canWrite || saving || loading || (admin && !groups && editor.user?.role !== "Admin")) return;
    setError("");
    setSuccess("");
    if ((nameRequired && !editor.name.trim()) || !editor.email.trim()) {
      setError("Name and email are required.");
      return;
    }
    if (editor.mode === "create" && editor.password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }
    const profile = { fullName: editor.name.trim(), preferredLocale: editor.preferredLocale };
    const changeGroups = admin && editor.user?.role === "User" &&
      selectionChanged(editor.groupIds, editor.previousGroupIds);
    let profileSaved = false;
    setSaving(true);
    try {
      if (editor.mode === "create") {
        const access = creatingAdmin ? { role: "Admin" as const } : admin ? { groupIds: editor.groupIds } : {};
        const created = await createCompanyUser(settings, {
          ...profile, email: editor.email.trim(), password: editor.password, ...access,
        });
        profileSaved = true;
        const assignAgents = admin && !creatingAdmin && editor.agentIds.length > 0;
        let createdId = Number(created.id);
        if (assignAgents && !(createdId > 0)) {
          const refreshedUsers = await fetchCompanyUsers(settings);
          createdId = refreshedUsers.find(
            (user) => user.email.toLowerCase() === editor.email.trim().toLowerCase(),
          )?.id ?? 0;
        }
        if (assignAgents) {
          if (!(createdId > 0)) throw new Error(text("agentSaveError"));
          await assignCompanyUserAgents(settings, createdId, editor.agentIds);
        }
      } else if (editor.user) {
        const changes = emailChanged ? { ...profile, email: editor.email.trim() } : profile;
        await updateCompanyUser(settings, editor.user.id, changeGroups
          ? { ...changes, groupIds: editor.groupIds, previousGroupIds: editor.previousGroupIds }
          : changes);
        if (changingOwnEmail) {
          onOwnEmailChanged(editor.email.trim());
          return;
        }
        profileSaved = true;
        if (admin && editor.user.role === "User" &&
          selectionChanged(editor.agentIds, editor.user.assignedAgents.map(agent => agent.id))) {
          await assignCompanyUserAgents(settings, editor.user.id, editor.agentIds);
        }
      }
      setSuccess(t(editor.mode === "create" ? "User created successfully." : "User updated successfully."));
      setEditor(null);
      await load();
    } catch (caught) {
      const { status, code } = (caught ?? {}) as { status?: number; code?: string };
      if (status === 409 && code === "email_in_use") {
        setError(text("emailTaken"));
      } else if (status !== 401 && (profileSaved || (changeGroups && status === 409))) {
        setEditor(null);
        await load();
        setError(text(profileSaved ? "agentSaveError" : "membershipConflict"));
      } else handleError(caught, "Unable to save user.");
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

  const query = agentSearch.trim().toLowerCase();
  const visibleAgents = query ? agents.filter(agent =>
    `${agent.name} ${agent.externalId ?? ""}`.toLowerCase().includes(query)) : agents;
  const closeEditor = () => { if (!saving) { setEditor(null); setError(""); } };

  return (
    <section className="panel user-management">
      <div className="section-heading user-management-heading">
        {inbox ? <div data-i18n-skip>
          <h1>{locale==="hy"?"Հրավերներ":locale==="ru"?"Приглашения":"Invitations"}</h1>
          <p>{locale==="hy"?"Հետևեք հրավերների կարգավիճակին և կառավարեք մուտքը։":locale==="ru"?"Проверяйте статус приглашений и управляйте доступом.":"Track delivery, resend invitations, and revoke pending links."}</p>
        </div> : <div><h1>User Management</h1><p>Create users, control access, and assign visible agents.</p></div>}
        {canWrite && <div className="iv-tools">
          {!inbox && <button type="button" className="secondary-button iv-create"
            disabled={loading || (admin && !groups)}
            onClick={() => { setError(""); setAgentSearch(""); setEditor(emptyEditor(locale)); }}>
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
      <div className="assignment-notice" role="note" data-i18n-skip>{text("userAccess")}</div>
      {canReadGroups && !loading && !groups && <div className="form-message error-message" role="alert" data-i18n-skip>
        {text("groupLoadError")}{" "}
        <button type="button" className="secondary-button" onClick={() => void load()}>{text("reload")}</button>
      </div>}
      {error && !editor ? <div className="form-message error-message" role="alert">{error}</div> : null}
      {success ? <div className="form-message success-message" role="status">{success}</div> : null}
      {loading ? <div className="empty-state"><p>Loading users…</p></div> :
        users.length === 0 ? <div className="empty-state"><h3>No users found</h3><p>Create the first user for this company.</p></div> :
        <div className="user-table-wrap">
          <table className="user-directory">
            <thead>
              <tr>
                <th scope="col" className="user-identity">User</th>
                {canReadGroups && <th scope="col" className="user-groups" data-i18n-skip>{text("title")}</th>}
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
              const restricted = !canDelegateSettings && memberships.get(user.id)?.some(group => group.hasSettings);
              const canEdit = !restricted && (admin || (!isSelf && user.role !== "Admin"));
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
                {canReadGroups && <td data-label={text("title")} className="user-groups" data-i18n-skip>
                  {user.role === "Admin" ? t("Admin") : !groups ? "—" :
                    memberships.get(user.id)?.map(group => group.name).join(", ") || text("accountOnly")}
                </td>}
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
                    <button type="button" className="secondary-button" aria-label={t("Edit")} title={t("Edit")} onClick={() => openEdit(user)}
                      disabled={admin && user.role !== "Admin" && !groups}>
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
      {editor && <dialog ref={openUserDialog} className="modal-card user-modal user-editor"
        aria-labelledby="user-editor-title" aria-modal="true"
        onCancel={event => { event.preventDefault(); closeEditor(); }}>
        <form onSubmit={submitEditor}>
          <div className="modal-heading">
            <span className="ue-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/>
                <path d="M2.5 20v-1a6.5 6.5 0 0 1 13 0v1"/>
                <path d={editor.mode === "create" ? "M19 8v6m-3-3h6" : "m15 13 5-5 2 2-5 5-3 1z"}/>
              </svg>
            </span>
            <h2 id="user-editor-title">{t(editor.mode === "create" ? "Create user" : "Edit user")}</h2>
            <button type="button" className="modal-close" disabled={saving} onClick={closeEditor} aria-label={t("Close")}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
            </button>
          </div>
          <div className="ue-body" data-i18n-skip>
            {admin && editor.mode === "create" && (
              <div className="ue-roles" role="radiogroup" aria-label={t("Role")}>
                {(["User", "Admin"] as const).map(role => (
                  <label key={role}>
                    <input type="radio" name="role" value={role} checked={editor.role === role} disabled={saving}
                      onChange={() => setEditor({ ...editor, role })} />
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      {role === "User" ? <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/></>
                        : <path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8.5 12l2.5 2.5 4.5-5"/>}
                    </svg>
                    {text(role === "User" ? "standardUser" : "companyAdmin")}
                  </label>
                ))}
              </div>
            )}
            {admin && editor.role === "Admin" && (
              <div className="ue-info" role="status">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/></svg>
                <div>{editor.mode === "edit" && <strong>{text("companyAdmin")}</strong>}{text("companyAdminHelp")}</div>
              </div>
            )}
            <div className="ue-fields">
              <label>{t("Name")}
                <input autoFocus autoComplete="off" value={editor.name} disabled={saving}
                  onChange={e => setEditor({ ...editor, name: e.target.value })} required={nameRequired} />
              </label>
              <label>{t("Email")}
                <input type="email" autoComplete="off" maxLength={256} value={editor.email} disabled={saving || (!admin && editor.mode === "edit")}
                  onChange={e => setEditor({ ...editor, email: e.target.value })} required />
              </label>
              <label>{t("Language")}
                <select value={editor.preferredLocale} disabled={saving}
                  onChange={e => setEditor({ ...editor, preferredLocale: e.target.value as LocaleCode })}>
                  {options.supportedLocales.map(option => <option key={option.code} value={option.code}>{option.nativeName}</option>)}
                </select>
              </label>
              {editor.mode === "create" && <label>{t("Password")}
                <input type="password" autoComplete="new-password" minLength={8} placeholder={t("At least 8 characters")}
                  value={editor.password} disabled={saving} onChange={e => setEditor({ ...editor, password: e.target.value })} required />
              </label>}
            </div>
            {emailChanged && <div className="ue-info" role="status">
              {text(changingOwnEmail ? "ownEmailChange" : "emailChange")}
            </div>}
            {!admin && <div className="ue-info">
              {editor.mode === "create" && text("accountOnlyHelp") + " "}{text("viewOnly")}
            </div>}
            {admin && editor.role === "User" && groups && <>
              <section className="ue-section" aria-labelledby="ue-groups">
                <h3 id="ue-groups">{text("title")} <span>{editor.groupIds.length}</span></h3>
                {groups.length ? <div className="ue-groups">
                  {groups.map(group => <label key={group.id}
                    title={group.hasSettings && !canDelegateSettings ? text("settingsRestricted") : undefined}>
                    <input type="checkbox" disabled={saving || (group.hasSettings && !canDelegateSettings)} checked={editor.groupIds.includes(group.id)}
                      onChange={e => setEditor({ ...editor, groupIds: updateSelection(editor.groupIds, group.id, e.target.checked) })} />
                    {group.name}
                  </label>)}
                </div> : <small>{text("empty")}</small>}
                {!editor.groupIds.length && <small role="status">{text("accountOnlyHelp")}</small>}
              </section>
              <section className="ue-section" aria-labelledby="ue-agents">
                <div className="ue-agent-header">
                  <h3 id="ue-agents">{t("Assigned agents")} <span>{editor.agentIds.length}</span></h3>
                  <div className="ue-search">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
                    <input type="search" placeholder={t("Search agents")} aria-label={t("Search agents")} value={agentSearch}
                      disabled={saving} onChange={e => setAgentSearch(e.target.value)} />
                  </div>
                </div>
                <div className="ue-agents">
                  {visibleAgents.length ? visibleAgents.map(agent => {
                    const code = agent.externalId?.trim();
                    return <label key={agent.id}>
                      <input type="checkbox" disabled={saving} checked={editor.agentIds.includes(agent.id)}
                        onChange={e => setEditor({ ...editor, agentIds: updateSelection(editor.agentIds, agent.id, e.target.checked) })} />
                      <span>{agent.name}{code && code.toLowerCase() !== agent.name.trim().toLowerCase() && <small>{code}</small>}</span>
                    </label>;
                  }) : <small role="status">{t("No matching agents.")}</small>}
                </div>
                {!editor.agentIds.length && <small>{text("noAgents")}</small>}
              </section>
            </>}
          </div>
          <div className="ue-footer">
            {error && <div className="form-message error-message" role="alert">{error}</div>}
            <div className="modal-actions">
              <button type="button" className="secondary-button" disabled={saving} onClick={closeEditor}>{t("Cancel")}</button>
              <button type="submit" disabled={saving || loading || !canWrite || (admin && !groups && editor.user?.role !== "Admin")}>
                {saving ? t("Saving…") : creatingAdmin ? text("createAdmin") : t("Save user")}
              </button>
            </div>
          </div>
        </form>
      </dialog>}

      {passwordUser ? <div className="modal-backdrop" role="presentation"><section className="modal-card user-modal" role="dialog" aria-modal="true" aria-labelledby="password-title">
        <div className="modal-heading"><h2 id="password-title">Reset password</h2><button type="button" className="modal-close" onClick={() => setPasswordUser(null)} aria-label="Close">×</button></div>
        <form className="grid-form" onSubmit={submitPassword}><label className="full-width">New password for {passwordUser.name}<input type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required /><small>At least 8 characters</small></label>
          <div className="modal-actions full-width"><button type="button" className="secondary-button" onClick={() => setPasswordUser(null)}>Cancel</button><button type="submit" disabled={saving}>{saving ? "Resetting…" : "Reset password"}</button></div>
        </form></section></div> : null}
    </section>
  );
}
