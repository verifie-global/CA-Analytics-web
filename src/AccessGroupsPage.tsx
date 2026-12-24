import { useEffect, useRef, useState, type FormEvent } from "react";
import { getGroups, saveGroup, deleteGroup, type AccessGroup, type GroupDirectory, type GroupDraft } from "./accessGroupsApi";
import { groupMessages } from "./groupMessages";
import { useI18n } from "./i18n";
import { isCompanyAdmin } from "./permissions";
import type { AppSettings } from "./types";
import "./accessGroups.css";

type Props = { settings: AppSettings; onUnauthorized: () => void };

export function AccessGroupsPage(props: Props) {
  const { baseUrl, companyId, userId, accessToken } = props.settings;
  if (!isCompanyAdmin(props.settings)) return null;
  return <GroupEditor key={JSON.stringify([baseUrl, companyId, userId, accessToken])} {...props} />;
}

function GroupEditor({ settings, onUnauthorized }: Props) {
  const { locale } = useI18n();
  const { text, label } = groupMessages(locale);
  const [directory, setDirectory] = useState<GroupDirectory>();
  const [editing, setEditing] = useState<AccessGroup>();
  const [draft, setDraft] = useState<GroupDraft>();
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState<"saved" | "removed">();
  const [error, setError] = useState<"error" | "conflict">();
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const logOut = useRef(onUnauthorized);
  logOut.current = onUnauthorized;

  function fail(reason: unknown) {
    const status = (reason as { status?: number })?.status;
    if (status === 401 || status === 403) return logOut.current();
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
    if (!draft || busy || (!remove && !draft.name.trim())) return;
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

  const query = filter.trim().toLowerCase();
  const matches = directory?.users.filter(user =>
    [user.fullName, user.email].some(value => value?.toLowerCase().includes(query)));
  return <section className="panel group-page" data-i18n-skip>
    <div className="section-heading">
      <div><h1>{text("title")}</h1><p>{text("intro")}</p></div>
      {!draft && directory && <button type="button" onClick={() => open()}>{text("add")}</button>}
    </div>
    {notice && <p className="form-message success-message" role="status">{text(notice)}</p>}
    {error && <div role="alert" className="form-message error-message">
      {text(error)} <button className="secondary-button small-button" type="button"
        onClick={() => reset(true)}>{text("reload")}</button>
    </div>}
    {!directory && !error && <p role="status">{text("load")}</p>}
    {directory && !draft && (directory.groups.length ? <div className="user-table-wrap">
      <table className="user-table"><thead><tr>
        <th>{text("name")}</th><th>{text("members")}</th><th>{text("read")}</th><th>{text("write")}</th><th />
      </tr></thead><tbody>{directory.groups.map(group => <tr key={group.id}>
        <td data-label={text("name")}><strong>{group.name}</strong></td>
        <td data-label={text("members")}>{group.userIds.length}</td>
        {(["read","write"] as const).map(level => <td key={level} data-label={text(level)}>
          {Object.keys(group.permissions).filter(key => group.permissions[key] === level).map(label).join(", ") || "—"}
        </td>)}
        <td><button type="button" className="secondary-button small-button" onClick={() => open(group)}>
          {text("edit")}</button></td>
      </tr>)}</tbody></table>
    </div> : <p>{text("empty")}</p>)}
    {directory && draft && <form onSubmit={submit}>
      <fieldset className="group-editor" disabled={busy}>
        <legend>{text(editing ? "edit" : "add")}</legend>
        <div className="group-columns">
          <div>
            <label>{text("name")}
              <input type="text" value={draft.name} autoFocus required maxLength={120}
                onChange={event => setDraft({ ...draft, name: event.currentTarget.value })} />
            </label>
            <h3>{text("members")} ({draft.userIds.length})</h3>
            <p>{text("admins")}</p>
            <input type="search" aria-label={text("search")} placeholder={text("search")}
              value={filter} onChange={event => setFilter(event.currentTarget.value)} />
            <div className="group-members">
              {matches?.length ? matches.map(user => <label key={user.id}>
                <input type="checkbox" checked={draft.userIds.includes(user.id)}
                  onChange={event => setDraft({ ...draft, userIds: event.currentTarget.checked
                    ? [...draft.userIds, user.id] : draft.userIds.filter(id => id !== user.id) })} />
                <span>{user.fullName || user.email}{!user.isActive && " · " + text("inactive")}
                  {user.fullName && <small>{user.email}</small>}</span>
              </label>) : <p>{text("noUsers")}</p>}
            </div>
          </div>
          <div>
            <h3>{text("permissions")}</h3>
            <p>{text("hint")}</p>
            <table aria-label={text("permissions")}>
              <thead><tr><th scope="col">{text("component")}</th>
                <th scope="col">{text("none")}</th><th scope="col">{text("read")}</th><th scope="col">{text("write")}</th>
              </tr></thead>
              <tbody>{directory.components.map(component => <tr key={component}>
                <th scope="row">{label(component)}</th>
                {(["none", "read", "write"] as const).map(level => <td key={level}>
                  <label><input type="radio" name={component} aria-label={label(component) + " · " + text(level)}
                    checked={(draft.permissions[component] ?? "none") === level}
                    onChange={() => {
                      const permissions = { ...draft.permissions };
                      if (level === "none") delete permissions[component];
                      else permissions[component] = level;
                      setDraft({ ...draft, permissions });
                    }} /></label>
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </div>
        <div className="group-actions">
          {editing && <button type="button" className="secondary-button" onClick={event => void submit(event, true)}>
            {text("remove")}</button>}
          <button type="button" className="secondary-button" onClick={() => reset(false)}>{text("cancel")}</button>
          <button type="submit" disabled={!draft.name.trim()}>{text("save")}</button>
        </div>
      </fieldset>
    </form>}
  </section>;
}
