import { ProCard, ProTable, StatisticCard, type ProColumns } from "@ant-design/pro-components";
import { Space, Tag } from "antd";
import type { ReactNode } from "react";
import { ComponentRegistry, type RuntimeComponent } from "@camille/schema-page-react";

type JsonRecord = Record<string, unknown>;

function ProPage({ children }: { children?: ReactNode }) {
  return <Space direction="vertical" size={16} style={{ display: "flex" }}>{children}</Space>;
}

function ProMetric({ label, value, suffix, tone }: JsonRecord) {
  return <StatisticCard statistic={{ title: String(label ?? ""), value: value as string | number, suffix: suffix as string | undefined, status: tone as "success" | "error" | "default" | undefined }} />;
}

function ProUsersTable({ title, columns = [], rows = [] }: JsonRecord) {
  const tableColumns = (Array.isArray(columns) ? columns : []).map((column) => {
    const item = column as JsonRecord;
    return { title: String(item.title ?? item.dataIndex ?? ""), dataIndex: String(item.dataIndex ?? "") };
  }) as ProColumns<JsonRecord>[];
  return <ProCard title={typeof title === "string" ? title : undefined}><ProTable<JsonRecord> rowKey="id" columns={tableColumns} dataSource={Array.isArray(rows) ? rows as JsonRecord[] : []} search={false} pagination={false} options={false} /></ProCard>;
}

function ProServiceStatus({ title, services = [] }: JsonRecord) {
  return <ProCard title={typeof title === "string" ? title : undefined}>{(Array.isArray(services) ? services : []).map((service, index) => {
    const item = service as JsonRecord;
    const status = String(item.status ?? "Unknown");
    return <div key={`${status}-${index}`} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0" }}><span>{String(item.name ?? "Service")}</span><Tag color={status === "Healthy" ? "success" : "warning"}>{status}</Tag></div>;
  })}</ProCard>;
}

export const antSchemaRegistry = new ComponentRegistry<RuntimeComponent>()
  .register({ type: "pro-page", component: ProPage as RuntimeComponent })
  .register({ type: "pro-metric", component: ProMetric as RuntimeComponent })
  .register({ type: "pro-table", component: ProUsersTable as RuntimeComponent })
  .register({ type: "pro-service-status", component: ProServiceStatus as RuntimeComponent });
