import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { EmbeddedRouteState, HostBridge, MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import "./styles.css";

const users = [
  { id: "4500001001", supplier: "Northwind", status: "Ready" },
  { id: "4500001002", supplier: "Contoso", status: "Review" },
  { id: "4500001003", supplier: "Fabrikam", status: "Blocked" }
];

function UsersApp({ bridge }: { bridge: HostBridge }) {
  const [selected, setSelected] = useState<string>(() => bridge.state?.read<string>("demo", "selectedUser") ?? users[0]!.id);
  const [route, setRoute] = useState<EmbeddedRouteState | undefined>(() => bridge.route?.current());

  useEffect(() => bridge.route?.subscribe(setRoute), [bridge]);

  useEffect(() => {
    bridge.state?.write("demo", "selectedUser", selected);
    bridge.events?.publish("demo.user.selected", { userId: selected });
    bridge.telemetry?.emit("demo.user.selected", { userId: selected });
  }, [bridge, selected]);

  return (
    <section className="demo-card" data-testid="users-app">
      <p className="eyebrow">React MicroApp</p>
      <h2>Purchase Users</h2>
      <p className="muted">Mounted through Camille into an isolated host target.</p>
      <div className="user-grid">
        {users.map((user) => (
          <button
            className={selected === user.id ? "user selected" : "user"}
            key={user.id}
            onClick={() => setSelected(user.id)}
            type="button"
          >
            <strong>{user.id}</strong>
            <span>{user.supplier}</span>
            <small>{user.status}</small>
          </button>
        ))}
      </div>
      <dl className="facts">
        <div><dt>Selected user</dt><dd data-testid="selected-user">{selected}</dd></div>
        <div><dt>Embedded route</dt><dd>{route?.path ?? "Unavailable"}</dd></div>
      </dl>
      <div className="actions">
        <button type="button" onClick={() => void bridge.notification?.show(`Selected ${selected}`)}>Host notification</button>
        <button type="button" onClick={() => void bridge.navigation?.go("/demo/operations")}>Open Operations</button>
      </div>
    </section>
  );
}

let root: Root | undefined;
let context: MicroAppMountContext | undefined;

export const reactUsersMicroApp: MicroAppModule = {
  bootstrap() {
    console.info("[framework-demo:react] bootstrap");
  },
  mount(nextContext) {
    context = nextContext;
    root = createRoot(nextContext.target);
    root.render(<UsersApp bridge={nextContext.bridge} />);
    nextContext.cleanup.add(() => {
      root?.unmount();
      root = undefined;
      context = undefined;
    });
  },
  activate() {
    context?.bridge.telemetry?.emit("demo.react.activate");
  },
  deactivate() {
    context?.bridge.telemetry?.emit("demo.react.deactivate");
  },
  suspend() {
    context?.target.setAttribute("data-suspended", "true");
  },
  resume() {
    context?.target.removeAttribute("data-suspended");
  },
  unmount() {
    root?.unmount();
    root = undefined;
    context = undefined;
  }
};

export default reactUsersMicroApp;
