import { createApp, defineComponent, h, onMounted, ref, type Component } from "vue";
import { DataSourceRegistry } from "@camille/data-engine";
import { MicroAppRouter, type MicroAppRouteRegistration } from "@camille/microapp-router";
import { PermissionEngine } from "@camille/permission-engine";
import { ComponentRegistry, createMicroAppRenderer } from "@camille/schema-page-vue";
import { ElAside, ElButton, ElCard, ElContainer, ElHeader, ElMain, ElMenu, ElMenuItem, ElTable, ElTableColumn, ElTag } from "element-plus";
import "element-plus/dist/index.css";
import routeCatalog from "../../microapps.json";
import "./styles.css";

type Row = { id: string; status: string; total: string };
type Summary = { healthy: number; total: number };
type Point = { label: string; value: number };
const sources = new DataSourceRegistry<void>()
  .register("user.list", async () => [
    { id: "ORD-2042", status: "Open", total: "$2,140" },
    { id: "ORD-2043", status: "Review", total: "$520" }
  ])
  .register("operations.summary", async () => ({ healthy: 11, total: 12 }))
  .register("operations.latency", async () => [
    { label: "00:00", value: 182 }, { label: "06:00", value: 164 },
    { label: "12:00", value: 241 }, { label: "18:00", value: 198 }
  ]);
const permissions = new PermissionEngine({ permissions: ["user.read", "user.create"] });

// Schemas carry message keys rather than literal strings, so one artifact serves every locale.
const messages: Record<string, string> = {
  "user-center.routes.users.title": "Users",
  "operations-dashboard.routes.operations.title": "Operations"
};
const translate = (key: string) => messages[key] ?? key;


const Stack = defineComponent({ setup: (_, { slots }) => () => h(ElMain, null, () => h(ElCard, { class: "panel", shadow: "always" }, () => slots.default?.())) });
const Heading = defineComponent({ props: { text: String }, setup: (props) => () => h("h1", props.text) });
const Button = defineComponent({ props: { label: String }, setup: (props) => () => h(ElButton, { type: "primary" }, () => props.label) });
const DataTable = defineComponent({
  setup() {
    const rows = ref<Row[]>([]);
    onMounted(async () => { rows.value = await sources.execute<Row[]>("user.list", {}, undefined); });
    return () => h(ElTable, { data: rows.value, stripe: true, class: "users" }, () => [
      h(ElTableColumn, { prop: "id", label: "User" }),
      h(ElTableColumn, { prop: "status", label: "Status" }, { default: ({ row }: { row: Row }) => h(ElTag, { type: row.status === "Open" ? "success" : "warning" }, () => row.status) }),
      h(ElTableColumn, { prop: "total", label: "Total" })
    ]);
  }
});

const Grid = defineComponent({ setup: (_, { slots }) => () => h(ElMain, null, () => h("div", { class: "schema-grid" }, slots.default?.())) });
const Metric = defineComponent({
  props: { label: String },
  setup(props) {
    const summary = ref<Summary>();
    onMounted(async () => { summary.value = await sources.execute<Summary>("operations.summary", {}, undefined); });
    return () => h(ElCard, { class: "panel", shadow: "always" }, () => [
      h("h2", { class: "metric-label" }, props.label),
      h("p", { class: "metric-value" }, summary.value ? `${summary.value.healthy} / ${summary.value.total}` : "—")
    ]);
  }
});
const Chart = defineComponent({
  props: { kind: String },
  setup(props) {
    const points = ref<Point[]>([]);
    onMounted(async () => { points.value = await sources.execute<Point[]>("operations.latency", {}, undefined); });
    return () => {
      const peak = Math.max(1, ...points.value.map((point) => point.value));
      return h(ElCard, { class: "panel", shadow: "always" }, () => [
        h("h2", { class: "metric-label" }, `Latency (${props.kind ?? "line"})`),
        h("div", { class: "schema-chart", role: "img", "aria-label": `Latency by hour, peak ${peak} milliseconds` },
          points.value.map((point) => h("span", { key: point.label, class: "schema-chart-bar", style: { height: `${Math.round((point.value / peak) * 100)}%` }, title: `${point.label}: ${point.value}ms` })))
      ]);
    };
  }
});

const registry = new ComponentRegistry<Component>()
  .register({ type: "stack", component: Stack })
  .register({ type: "heading", component: Heading })
  .register({ type: "data-table", component: DataTable })
  .register({ type: "button", component: Button })
  .register({ type: "grid", component: Grid })
  .register({ type: "metric", component: Metric })
  .register({ type: "chart", component: Chart });
async function bootstrap() {
  if (location.pathname === "/") history.replaceState(null, "", "/microapps/user-center/users");
  const router = new MicroAppRouter(routeCatalog as MicroAppRouteRegistration[]);
  const loaded = await router.load(location.pathname);
  const Renderer = createMicroAppRenderer({ schema: loaded.schema, routePath: loaded.routePath, registry, hasPermission: (permission) => permissions.has(permission), translate, nodeFallback: ({ nodeId, type, retry }) => h(ElCard, { class: "panel" }, () => [h("p", `${type} (${nodeId}) could not be displayed.`), h(ElButton, { size: "small", onClick: retry }, () => "Retry")]) });
  const menuItems = loaded.menu?.items.filter((item) => !item.permission || permissions.has(item.permission)) ?? [];
  const App = defineComponent({ setup: () => () => h(ElContainer, { class: "shell" }, { default: () => [
    h(ElHeader, { class: "topbar" }, () => "Camille · Vue + Element Plus"),
    h(ElContainer, null, { default: () => [
      h(ElAside, { width: "220px", class: "sider" }, () => h(ElMenu, { defaultActive: location.href }, () => menuItems.map((item) => {
        const target = item.href ?? item.path!;
        return h(ElMenuItem, { index: target, onClick: () => location.assign(target) }, () => item.name);
      }))),
      h(Renderer)
    ] })
  ] }) });
  createApp(App).mount("#app");
}

void bootstrap().catch((error: unknown) => {
  const target = document.getElementById("app");
  if (target) target.textContent = error instanceof Error ? error.message : String(error);
});
