import type { MeUser, PermissionsResponse } from "@devspace/contracts";
import { permissionLabel } from "@devspace/contracts";
import type { ReactNode } from "react";

export type NavItem = {
  id: string;
  label: string;
};

type AppShellProps = {
  title: string;
  user: MeUser;
  permissions: PermissionsResponse;
  nav: NavItem[];
  onSignOut: () => void;
  children?: ReactNode;
};

export function AppShell(props: AppShellProps) {
  return (
    <div className="shell">
      <aside className="shell-nav">
        <h1>{props.title}</h1>
        <ul>
          {props.nav.length === 0 ? <li>No sections for this account yet</li> : null}
          {props.nav.map((item) => (
            <li key={item.id}>{item.label}</li>
          ))}
        </ul>
      </aside>
      <main className="shell-main">
        <div className="user-card">
          <strong>{props.user.name}</strong>
          <div className="muted">{props.user.email}</div>
          <div className="muted">
            {props.user.isOwner ? "Owner" : props.permissions.admin ? "Admin" : "Signed in"}
            {props.user.regionId ? ` · ${props.user.regionId}` : ""}
          </div>
          <p className="muted">
            Permissions:{" "}
            {props.permissions.permissions.length === 0
              ? "none"
              : props.permissions.permissions.map((grant) => permissionLabel(grant.permission)).join(", ")}
          </p>
          <button type="button" onClick={props.onSignOut}>
            Sign out
          </button>
        </div>
        {props.children ?? (
          <p className="muted">
            This is an empty frame. Dashboard screens wait for design approval.
          </p>
        )}
      </main>
    </div>
  );
}
