import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { getGroups, saveGroup, deleteGroup, type AccessGroup, type GroupDirectory, type GroupDraft, type GroupAccess } from "./accessGroupsApi";
import { groupMessages } from "./groupMessages";
import { useI18n } from "./i18n";
import { isCompanyAdmin, isSettingsPermission, permits } from "./permissions";
import type { AppSettings } from "./types";
import "./accessGroups.css";

type Props = { settings: AppSettings; onUnauthorized: () => void };
type Tab = "user-management" | "access-groups" | "invitations";

export function UserManagementTabs({ active, onSelect, users, groups, invitations, children }: {
  invitations?: boolean;
  active: Tab; onSelect: (route: Tab) => void; users: boolean; groups: boolean; children: ReactNode;
}) {
  const { locale } = useI18n();
  const { text } = groupMessages(locale);
  const tabs = (["user-management", "access-groups", "invitations"] as const).filter(tab =>
    tab === "user-management" ? users : tab === "access-groups" ? groups : invitations);
  return <div className="management-workspace">
    <div role="tablist" aria-label={text("management")} className="management-tabs" data-i18n-skip>
      {tabs.map(tab => <button type="button" role="tab" key={tab} id={"tab-" + tab}
        tabIndex={active === tab ? 0 : -1} aria-selected={active === tab} aria-controls="management-page"
        onClick={() => { if (active !== tab) onSelect(tab); }}
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const target = event.key === "Home" ? tabs[0] : event.key === "End"
            ? tabs[tabs.length - 1] : tabs[(tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
          if (target && target !== active) {
            onSelect(target);
            document.getElementById("tab-" + target)?.focus();
          }
        }}>{tab === "invitations" ? (locale === "hy" ? "Հրավերներ" : locale === "ru" ? "Приглашения" : "Invitations") : text(tab === "user-management" ? "users" : "title")}</button>)}
    </div>
    <div id="management-page" role="tabpanel" aria-labelledby={"tab-" + active}>{children}</div>
  </div>;
}

export function AccessGroupsPage(props: Props) {
  const { baseUrl, companyId, userId, accessToken } = props.settings;
  const admin = isCompanyAdmin(props.settings);
  if (!admin && !permits(props.settings, "users.groups")) return null;
  const identity = [baseUrl, companyId, userId, accessToken, admin, permits(props.settings, "users")];
  return <GroupEditor key={JSON.stringify(identity)} {...props} />;
}

// These relationships affect layout only. Inheritance comes from the API catalog.
const sections: Record<string, string> = {
  audio: "calls", exports: "calls", ask: "calls", "users.groups": "users",
  surveyResponses: "surveys",
  surveyCampaigns: "surveys",
  surveyFeedback: "surveys",
  studioChat: "agentStudio", studioTools: "agentStudio", studioWorkflows: "agentStudio",
  studioKnowledge: "agentStudio", studioVoice: "agentStudio", studioPhone: "agentStudio",
  studioGenerator: "agentStudio",
};
const viewOnly = (catalog: GroupDirectory, key: string) =>
  key === "users.groups" || !!catalog.readOnlyComponents?.includes(key);

function groupLevels(catalog: GroupDirectory, permissions: GroupDraft["permissions"]) {
  const levels = new Map<string, GroupAccess>();
  const implied = new Set<string>();
  const parents = catalog.parents ?? {};
  for (const key of catalog.components) {
    const value = permissions[key] ?? permissions[parents[key]] ?? "none";
    levels.set(key, value === "write" && viewOnly(catalog, key) ? "read" : value);
  }
  // A child can open its parent. This must never grant access to siblings.
  for (const [key, parent] of Object.entries(parents)) {
    if (levels.has(key) && levels.get(key) !== "none" && levels.get(parent) === "none") {
      levels.set(parent, "read");
      implied.add(parent);
    }
  }
  return { levels, implied };
}

function PermissionMatrix({ catalog, permissions, onChange }: {
  catalog: GroupDirectory; permissions: GroupDraft["permissions"];
  onChange?: (permissions: GroupDraft["permissions"]) => void;
}) {
  const { locale } = useI18n();
  const { text, label } = groupMessages(locale);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const query = search.toLowerCase().trim();
  const { levels, implied } = groupLevels(catalog, permissions);
  const children = new Map<string, string[]>();
  for (const key of catalog.components) {
    const parent = catalog.parents?.[key] ?? sections[key];
    const section = parent && levels.has(parent) ? parent : "";
    if (!children.has(section)) children.set(section, []);
    children.get(section)!.push(key);
  }
  const parents = Array.from(children.keys()).filter(Boolean);
  const allOpen = parents.every(key => expanded.includes(key));
  const matches = (key: string) => label(key).toLowerCase().includes(query);
  const relevant = (key: string): boolean => matches(key) || !!children.get(key)?.some(relevant);

  function row(key: string, depth: number, includeAll: boolean): ReactNode {
    const nested = children.get(key) ?? [];
    const editable = !!onChange && (!isSettingsPermission(key) || !!catalog.canDelegateSettings);
    const inheritable = !!catalog.parents?.[key];
    const selected = permissions[key] ?? (inheritable ? "inherit" : "none");
    const effective = levels.get(key)!;
    const open = !!query || expanded.includes(key);
    const choices = (["inherit", "none", "read", "write"] as const).filter(level =>
      (level !== "inherit" || inheritable) && (level !== "write" || !viewOnly(catalog, key)));
    const overrides = nested.filter(k => catalog.parents?.[k] && permissions[k] != null).length;
    return <li key={key}>
      <div className="group-rule" data-root={!depth} data-editable={editable}>
        <div>
          {nested.length ? <button type="button" className="group-expand" aria-expanded={open}
            aria-label={label(key)} disabled={!!query}
            onClick={() => setExpanded(open ? expanded.filter(item => item !== key) : [...expanded, key])}>
            <span aria-hidden="true">›</span>{label(key)}
          </button> : <strong>{label(key)}</strong>}
          {depth > 0 && !inheritable && <small>{text("independent")}</small>}
          {key === "processingSettings" && <small>{text(catalog.canDelegateSettings ? "sharedSettings" : "settingsRestricted")}</small>}
          {key === "surveyFeedback" && <small>{text("feedbackAccess")}</small>}
          {key === "users.groups" && <small>{text("viewOnly")}</small>}
          {overrides > 0 && <small>{text("overrides")} · {overrides}</small>}
          {implied.has(key) && <small>{text("implied")}</small>}
        </div>
        {editable && onChange && <div className="group-choices" role="radiogroup" aria-label={label(key)}>
          {choices.map(level => <label key={level}>
            <input type="radio" name={key} checked={selected === level}
              aria-label={label(key) + " · " + text(level)}
              onChange={() => {
                const next = { ...permissions };
                if (level === "inherit" || (level === "none" && !inheritable)) delete next[key];
                else next[key] = level;
                onChange(next);
              }} />
            <span>{text(level)}</span>
          </label>)}
        </div>}
        <span className="group-effective" data-level={effective}
          aria-label={label(key) + " · " + text("effective")}>{text(effective)}</span>
      </div>
      {!!nested.length && open && <ul>
        {nested.filter(k => includeAll || matches(key) || relevant(k)).map(k =>
          row(k, depth + 1, includeAll || matches(key)))}
      </ul>}
    </li>;
  }
  const roots = (children.get("") ?? []).filter(relevant);
  return <div className="group-matrix">
    <h3>{text("permissions")}</h3>
    {onChange && <p>{text("hint")}</p>}
    <div className="group-tools">
      <input type="search" value={search} placeholder={text("find")} aria-label={text("find")}
        onChange={event => setSearch(event.currentTarget.value)} />
      {!!parents.length && !query && <button type="button" className="secondary-button small-button"
        onClick={() => setExpanded(allOpen ? [] : parents)}>{text(allOpen ? "collapse" : "expand")}</button>}
    </div>
    <div className="group-captions"><span>{text("component")}</span><span>{text("effective")}</span></div>
    {roots.length ? <ul className="group-tree" aria-label={text("permissions")}>
      {roots.map(key => row(key, 0, false))}
    </ul> : <p>{text("noComponents")}</p>}
  </div>;
}

function GroupEditor({ settings, onUnauthorized }: Props) {
  const admin = isCompanyAdmin(settings);
  const { locale } = useI18n();
  const { text } = groupMessages(locale);
  const [directory, setDirectory] = useState<GroupDirectory>();
  const [editing, setEditing] = useState<AccessGroup>();
  const [draft, setDraft] = useState<GroupDraft>();
  const mayEdit = (group?: AccessGroup) => admin && (!group?.hasSettings || !!directory?.canDelegateSettings);
  const canEdit = mayEdit(editing);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState<"saved" | "removed">();
  const [error, setError] = useState<"error" | "conflict" | "forbidden">();
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const logOut = useRef(onUnauthorized);
  logOut.current = onUnauthorized;

  function fail(reason: unknown) {
    const status = (reason as { status?: number })?.status;
    if (status === 401) return logOut.current();
    if (status === 403) {
      setDirectory(undefined);
      setDraft(undefined);
      setEditing(undefined);
      setError("forbidden");
      return;
    }
    setError(status === 409 || status === 404 ? "conflict" : "error");
  }
  useEffect(() => {
    const controller = new AbortController();
    getGroups(settings, controller.signal).then(data => {
      if (!controller.signal.aborted) setDirectory(data);
    }).catch(reason => { if (!controller.signal.aborted) fail(reason); });
    return () => controller.abort();
  }, [reload, settings]);

  function open(group?: AccessGroup) {
    setNotice(undefined);
    setError(undefined);
    setFilter("");
    setEditing(group);
    setDraft(group ?? { name: "", userIds: [], permissions: {} });
  }

  function reset(refresh: boolean) {
    setDraft(undefined);
    setEditing(undefined);
    setError(undefined);
    if (refresh) {
      setDirectory(undefined);
      setReload(value => value + 1);
    }
  }

  async function submit(event: FormEvent, remove = false) {
    event.preventDefault();
    if (!canEdit || !draft || busy || (!remove && !draft.name.trim())) return;
    if (remove && (!editing || !window.confirm(text("confirm")))) return;
    setBusy(true);
    setError(undefined);
    try {
      if (remove && editing) await deleteGroup(settings, editing);
      else await saveGroup(settings, draft, editing);
      setNotice(remove ? "removed" : "saved");
      reset(true);
    } catch (reason) { fail(reason); }
    finally { setBusy(false); }
  }

  const maySeeMembers = admin || permits(settings, "users");
  const query = filter.trim().toLowerCase();
  const matches = directory?.users.filter(user =>
    (canEdit || draft?.userIds.includes(user.id)) &&
    [user.fullName, user.email].some(value => value?.toLowerCase().includes(query)));
  return <section className="panel group-page" data-i18n-skip>
    <div className="section-heading">
      <div><h1>{text("title")}</h1><p>{text("intro")}</p></div>
      {admin && !draft && directory && <button type="button" onClick={() => open()}>{text("add")}</button>}
    </div>
    {!admin && <p>{text("viewOnly")}</p>}
    {notice && <p className="form-message success-message" role="status">{text(notice)}</p>}
    {error && <div role="alert" className="form-message error-message">
      {text(error)} <button className="secondary-button small-button" type="button"
        onClick={() => reset(true)}>{text("reload")}</button>
    </div>}
    {!directory && !error && <p role="status">{text("load")}</p>}
    {directory && !draft && (directory.groups.length ? <div className="user-table-wrap">
      <table className="user-table"><thead><tr>
        <th>{text("name")}</th><th>{text("members")}</th><th>{text("read")}</th><th>{text("write")}</th><th />
      </tr></thead><tbody>{directory.groups.map(group => {
        const levels = Array.from(groupLevels(directory, group.permissions).levels.values());
        return <tr key={group.id}>
          <td data-label={text("name")}><strong>{group.name}</strong></td>
          <td data-label={text("members")}>{group.memberCount ?? group.userIds.length}</td>
          {(["read","write"] as const).map(level => <td key={level} data-label={text(level)}>
            {levels.filter(access => access === level).length}
          </td>)}
          <td><button type="button" className="secondary-button small-button" onClick={() => open(group)}>
            {text(mayEdit(group) ? "edit" : "view")}</button></td>
        </tr>;
      })}</tbody></table>
    </div> : <p>{text("empty")}</p>)}
    {directory && draft && <form onSubmit={submit}>
      <fieldset className="group-editor" disabled={busy}>
        <legend>{canEdit ? text(editing ? "edit" : "add") : draft.name}</legend>
        <div className="group-columns">
          <div>
            {canEdit ? <label>{text("name")}
              <input type="text" value={draft.name} autoFocus required maxLength={120}
                onChange={event => setDraft({ ...draft, name: event.currentTarget.value })} />
            </label> : <button type="button" className="secondary-button" onClick={() => reset(false)}>{text("back")}</button>}
            <h3>{text("members")} ({canEdit ? draft.userIds.length : editing?.memberCount ?? draft.userIds.length})</h3>
            {!maySeeMembers ? <p>{text("membersHidden")}</p> : <>
              {canEdit && <p>{text("admins")}</p>}
              <input type="search" aria-label={text("search")} placeholder={text("search")}
                value={filter} onChange={event => setFilter(event.currentTarget.value)} />
              <div className="group-members">
                {matches?.length ? matches.map(user => <label key={user.id}>
                  {canEdit && <input type="checkbox" checked={draft.userIds.includes(user.id)}
                    onChange={event => setDraft({ ...draft, userIds: event.currentTarget.checked
                      ? [...draft.userIds, user.id] : draft.userIds.filter(id => id !== user.id) })} />}
                  <span>{user.fullName || user.email}{!user.isActive && " · " + text("inactive")}
                    {user.fullName && <small>{user.email}</small>}</span>
                </label>) : <p>{text("noUsers")}</p>}
              </div>
            </>}
          </div>
          <PermissionMatrix catalog={directory} permissions={draft.permissions}
            onChange={canEdit ? permissions => setDraft({ ...draft, permissions }) : undefined} />
        </div>
        {canEdit && <div className="group-actions">
          {editing && <button type="button" className="secondary-button" onClick={event => void submit(event, true)}>
            {text("remove")}</button>}
          <button type="button" className="secondary-button" onClick={() => reset(false)}>{text("cancel")}</button>
          <button type="submit" disabled={!draft.name.trim()}>{text("save")}</button>
        </div>}
      </fieldset>
    </form>}
  </section>;
}
