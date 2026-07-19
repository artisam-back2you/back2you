"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ASSIGNABLE_ROLES, type AssignableRole, type UserView } from "@/lib/schemas/user";

/**
 * Tenant user management (issue #45, SPEC §8.2). Reads the server-rendered
 * `initial` list and mutates through `POST /api/users` (create) + `PATCH
 * /api/users/:id` (role / deactivate) — both Admin-gated in the DAL. After a
 * mutation `router.refresh()` re-renders the server component with fresh data.
 */
export default function UsersManager({
  initial,
  currentUserId,
}: {
  initial: UserView[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AssignableRole>("STAFF");
  const [tempPassword, setTempPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apiSend(url: string, method: "POST" | "PATCH", body: unknown): Promise<boolean> {
    setError(null);
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { error?: { message?: string } | null };
    if (!res.ok || json.error) {
      setError(json.error?.message ?? "Something went wrong.");
      return false;
    }
    return true;
  }

  async function create() {
    setBusy(true);
    try {
      const ok = await apiSend("/api/users", "POST", {
        username: username.trim(),
        name: name.trim(),
        ...(email.trim() ? { email: email.trim() } : {}),
        role,
        tempPassword,
      });
      if (ok) {
        setUsername("");
        setName("");
        setEmail("");
        setTempPassword("");
        setRole("STAFF");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(id: string, nextRole: AssignableRole) {
    setBusy(true);
    try {
      if (await apiSend(`/api/users/${id}`, "PATCH", { role: nextRole })) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function setActive(id: string, isActive: boolean) {
    setBusy(true);
    try {
      if (await apiSend(`/api/users/${id}`, "PATCH", { isActive })) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const canSubmit =
    username.trim().length >= 3 && name.trim().length > 0 && tempPassword.length >= 12;

  return (
    <div className="flex flex-col gap-gutter">
      <header className="flex flex-col gap-stack-sm">
        <h1 className="text-2xl font-bold tracking-tight text-on-surface">Users</h1>
        <p className="text-sm text-on-surface-variant">
          Manage the people in your workspace and their roles. Staff cannot see this page.
        </p>
      </header>

      {error ? (
        <p className="rounded-lg bg-error/10 px-4 py-2 text-sm font-medium text-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-6">
        <h2 className="mb-stack-md text-sm font-bold uppercase tracking-wide text-on-surface-variant">
          Add a user
        </h2>
        <div className="flex flex-wrap items-end gap-stack-md">
          <Field label="Username">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="jsmith"
              className={inputCls}
            />
          </Field>
          <Field label="Name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Smith"
              className={inputCls}
            />
          </Field>
          <Field label="Email (optional)">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              className={inputCls}
            />
          </Field>
          <Field label="Role">
            <select value={role} onChange={(e) => setRole(e.target.value as AssignableRole)} className={inputCls}>
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Temp password (≥12 chars)">
            <input
              type="password"
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              placeholder="temporary passphrase"
              className={inputCls}
            />
          </Field>
          <button
            type="button"
            onClick={create}
            disabled={busy || !canSubmit}
            className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
          >
            {busy ? "Saving…" : "Add user"}
          </button>
        </div>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-outline-variant bg-surface-container-lowest">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-outline-variant text-xs uppercase tracking-wide text-on-surface-variant">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last login</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {initial.map((u) => {
              const self = u.id === currentUserId;
              const assignable = ASSIGNABLE_ROLES.includes(u.role as AssignableRole);
              return (
                <tr key={u.id} className="border-b border-outline-variant/50 last:border-0">
                  <td className="px-4 py-3 font-medium text-on-surface">{u.name}</td>
                  <td className="px-4 py-3 text-on-surface-variant">{u.username}</td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      disabled={busy || self || !assignable}
                      onChange={(e) => changeRole(u.id, e.target.value as AssignableRole)}
                      className="rounded-lg border border-outline-variant bg-surface px-2 py-1 text-sm text-on-surface outline-none focus:border-primary disabled:opacity-50"
                    >
                      {assignable ? (
                        ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))
                      ) : (
                        <option value={u.role}>{u.role}</option>
                      )}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        u.isActive ? "bg-primary/10 text-primary" : "bg-surface-container text-on-surface-variant"
                      }`}
                    >
                      {u.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-on-surface-variant">
                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      disabled={busy || self}
                      onClick={() => setActive(u.id, !u.isActive)}
                      className="rounded-full border border-outline-variant px-3 py-1 text-xs font-semibold text-on-surface transition-all hover:bg-surface-container active:scale-95 disabled:opacity-40"
                    >
                      {u.isActive ? "Deactivate" : "Reactivate"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

const inputCls =
  "w-44 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface outline-none focus:border-primary";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-base">
      <span className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}
