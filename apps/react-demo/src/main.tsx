import { StrictMode, useEffect, useState, type ComponentType, type PropsWithChildren, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DataSourceRegistry } from "@camille/data-engine";
import { MicroAppRouter, type LoadedMicroAppRoute, type MicroAppRouteRegistration } from "@camille/microapp-router";
import { PermissionEngine } from "@camille/permission-engine";
import { ComponentRegistry, MicroAppRenderer, type RuntimeComponent } from "@camille/schema-page-react";
import { PageContainer, ProCard, ProLayout, ProTable, type ProColumns } from "@ant-design/pro-components";
import { CodeOutlined, TableOutlined } from "@ant-design/icons";
import { Button as AntButton, ConfigProvider, Statistic, Typography } from "antd";
import "antd/dist/reset.css";
import routeCatalog from "../../microapps.json";
import "./styles.css";

type Row = { id: string; status: string; total: string };
type Summary = { healthy: number; total: number };
type Point = { label: string; value: number };
const dataSources = new DataSourceRegistry<void>()
  .register("user.list", async () => [
    { id: "ORD-1042", status: "Open", total: "$1,280" },
    { id: "ORD-1043", status: "Review", total: "$860" }
  ])
  .register("operations.summary", async () => ({ healthy: 11, total: 12 }))
  .register("operations.latency", async () => [
    { label: "00:00", value: 182 }, { label: "06:00", value: 164 },
    { label: "12:00", value: 241 }, { label: "18:00", value: 198 }
  ]);
const permissions = new PermissionEngine({ permissions: ["user.read", "user.create"] });

function Stack({ children }: PropsWithChildren) { return <PageContainer title="User Center" subTitle="Schema-driven React host"><ProCard>{children}</ProCard></PageContainer>; }
function Heading({ text }: { text?: string }) { return <Typography.Title level={2}>{text}</Typography.Title>; }
function Button({ label }: { label?: string }) { return <AntButton type="primary">{label}</AntButton>; }
function DataTable() {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { void dataSources.execute<Row[]>("user.list", {}, undefined).then(setRows); }, []);
  const columns: ProColumns<Row>[] = [{ title: "User", dataIndex: "id" }, { title: "Status", dataIndex: "status", valueType: "select", valueEnum: { Open: { text: "Open", status: "Success" }, Review: { text: "Review", status: "Processing" } } }, { title: "Total", dataIndex: "total", search: false }];
  return <ProTable<Row> rowKey="id" columns={columns} dataSource={rows} search={false} pagination={false} toolbar={{ title: "Recent users" }} />;
}

function Grid({ children }: PropsWithChildren) {
  return <PageContainer title="Operations" subTitle="Schema-driven React host"><div className="schema-grid">{children}</div></PageContainer>;
}
function Metric({ label }: { label?: string }) {
  const [summary, setSummary] = useState<Summary>();
  useEffect(() => { void dataSources.execute<Summary>("operations.summary", {}, undefined).then(setSummary); }, []);
  return <ProCard title={label} busered><Statistic value={summary ? summary.healthy : "—"} suffix={summary ? `/ ${summary.total}` : undefined} /></ProCard>;
}
function Chart({ kind }: { kind?: string }) {
  const [points, setPoints] = useState<Point[]>([]);
  useEffect(() => { void dataSources.execute<Point[]>("operations.latency", {}, undefined).then(setPoints); }, []);
  const peak = Math.max(1, ...points.map((point) => point.value));
  return (
    <ProCard title={`Latency (${kind ?? "line"})`} busered>
      <div className="schema-chart" role="img" aria-label={`Latency by hour, peak ${peak} milliseconds`}>
        {points.map((point) => (
          <span key={point.label} className="schema-chart-bar" style={{ height: `${Math.round((point.value / peak) * 100)}%` }} title={`${point.label}: ${point.value}ms`} />
        ))}
      </div>
    </ProCard>
  );
}

const registry = new ComponentRegistry<RuntimeComponent>()
  .register({ type: "stack", component: Stack as ComponentType<Record<string, unknown>> })
  .register({ type: "heading", component: Heading as ComponentType<Record<string, unknown>> })
  .register({ type: "data-table", component: DataTable as ComponentType<Record<string, unknown>> })
  .register({ type: "button", component: Button as ComponentType<Record<string, unknown>> })
  .register({ type: "grid", component: Grid as ComponentType<Record<string, unknown>> })
  .register({ type: "metric", component: Metric as ComponentType<Record<string, unknown>> })
  .register({ type: "chart", component: Chart as ComponentType<Record<string, unknown>> });


// Schemas carry message keys rather than literal strings, so one artifact serves every locale.
const messages: Record<string, string> = {
  "user-center.routes.users.title": "Users",
  "operations-dashboard.routes.operations.title": "Operations"
};
const translate = (key: string) => messages[key] ?? key;

const router = new MicroAppRouter(routeCatalog as MicroAppRouteRegistration[]);

function App() {
  const [loaded, setLoaded] = useState<LoadedMicroAppRoute>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (location.pathname === "/") history.replaceState(null, "", "/microapps/user-center/users");
    const controller = new AbortController();
    void router.load(location.pathname, controller.signal)
      .then(setLoaded)
      // The cleanup below aborts the in-flight load, and StrictMode runs this effect twice. An
      // abort this component initiated is not a failure worth showing the user.
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => controller.abort();
  }, []);
  const iconRegistry: Record<string, ReactNode> = { table: <TableOutlined />, react: <CodeOutlined />, vue: <CodeOutlined /> };
  const routes = loaded?.menu?.items.filter((item) => !item.permission || permissions.has(item.permission)).map((item) => ({ path: item.href ?? item.path, name: item.name, icon: item.icon ? iconRegistry[item.icon] : undefined })) ?? [];
  return <ConfigProvider theme={{ token: { colorPrimary: "#315bea", buserRadius: 8 } }}><ProLayout title="Camille" layout="side" fixedHeader fixSiderbar location={{ pathname: location.pathname }} route={{ routes }} menuItemRender={(item, dom) => <a href={item.path}>{dom}</a>}><div className="content">{error && <ProCard>{error}</ProCard>}{!loaded && !error && <ProCard loading />}{loaded && <MicroAppRenderer schema={loaded.schema} routePath={loaded.routePath} registry={registry} hasPermission={(permission) => permissions.has(permission)} translate={translate} nodeFallback={({ nodeId, type, retry }) => <ProCard><p>{type} ({nodeId}) could not be displayed.</p><AntButton size="small" onClick={retry}>Retry</AntButton></ProCard>} />}</div></ProLayout></ConfigProvider>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
