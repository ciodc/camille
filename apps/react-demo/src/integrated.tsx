import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StyleProvider } from "@ant-design/cssinjs";
import { ProCard, ProTable, StatisticCard, type ProColumns } from "@ant-design/pro-components";
import { Button, ConfigProvider, Space, Tag } from "antd";
import resetCss from "antd/dist/reset.css?inline";
import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";

type User = { id: string; customer: string; status: "Open" | "Review" | "Completed"; total: number };
const users: User[] = [
  { id: "ORD-1042", customer: "Acme Pte Ltd", status: "Open", total: 1280 },
  { id: "ORD-1043", customer: "Northstar Labs", status: "Review", total: 860 },
  { id: "ORD-1044", customer: "Atlas Retail", status: "Completed", total: 2240 }
];

function UsersApp({ context }: { context: MicroAppMountContext }) {
  const [selected, setSelected] = useState<User>();
  const columns: ProColumns<User>[] = [
    { title: "User", dataIndex: "id" }, { title: "Customer", dataIndex: "customer" },
    { title: "Status", dataIndex: "status", render: (_, row) => <Tag color={row.status === "Open" ? "green" : row.status === "Review" ? "gold" : "blue"}>{row.status}</Tag> },
    { title: "Total", dataIndex: "total", valueType: "money" },
    { title: "Action", valueType: "option", render: (_, row) => <Button type="link" onClick={() => { setSelected(row); context.bridge.state?.write("users", "selected", row); context.bridge.events?.publish("user.selected", row); context.bridge.logger?.info("User selected", { userId: row.id }); }}>Inspect</Button> }
  ];
  return <ConfigProvider theme={{ token: { colorPrimary: context.bridge.theme?.read().colorPrimary ?? "#315bea" } }}><Space direction="vertical" size={16} style={{ display: "flex", padding: 24 }}><ProCard title="React User Center" extra={<Button onClick={() => void context.bridge.navigation?.go("/vue/users")}>Open Vue analytics</Button>}><StatisticCard.Group><StatisticCard statistic={{ title: "Open users", value: 1 }} /><StatisticCard statistic={{ title: "Under review", value: 1 }} /><StatisticCard statistic={{ title: "User value", value: 4380, prefix: "$" }} /></StatisticCard.Group></ProCard><ProTable<User> rowKey="id" columns={columns} dataSource={users} search={false} pagination={false} toolbar={{ title: "Recent users" }} />{selected && <ProCard title="Selected user">{selected.id} · {selected.customer}</ProCard>}</Space></ConfigProvider>;
}

export const reactUsersModule: MicroAppModule = (() => {
  let root: Root | undefined;
  return {
    mount(context) { const style = document.createElement("style"); style.textContent = resetCss; context.shadowRoot.prepend(style); root = createRoot(context.target); root.render(<StyleProvider container={context.shadowRoot}><UsersApp context={context} /></StyleProvider>); context.cleanup.add(() => { root?.unmount(); root = undefined; }); },
    unmount() { root?.unmount(); root = undefined; }
  };
})();
