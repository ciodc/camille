import { createApp, defineComponent, h, onMounted, ref, type App } from "vue";
import { ElButton, ElCard, ElCol, ElRow, ElStatistic, ElTable, ElTableColumn, ElTag } from "element-plus";
import elementCss from "element-plus/dist/index.css?inline";
import type { MicroAppModule } from "@camille/bridge-core";

type User = { id: string; customer: string; status: string; total: number };
export const vueUsersModule: MicroAppModule = (() => {
  let app: App | undefined;
  return {
    mount(context) {
      const style = document.createElement("style"); style.textContent = elementCss; context.shadowRoot.prepend(style);
      const BusinessUI = defineComponent({ setup() { const selected = ref<User | undefined>(context.bridge.state?.read("users", "selected")); onMounted(() => { const unsubscribe = context.bridge.events?.subscribe("user.selected", (payload) => { selected.value = payload as User; }); if (unsubscribe) context.cleanup.add(unsubscribe); }); return () => h("div", { style: "padding:24px;font-family:system-ui" }, [h(ElCard, { header: "Vue User Analytics" }, { default: () => [h(ElRow, { gutter: 16 }, () => [h(ElCol, { span: 8 }, () => h(ElStatistic, { title: "Users", value: 3 })), h(ElCol, { span: 8 }, () => h(ElStatistic, { title: "Active", value: 2 })), h(ElCol, { span: 8 }, () => h(ElStatistic, { title: "Value", value: 4380, prefix: "$" }))]), h(ElButton, { type: "primary", onClick: () => void context.bridge.navigation?.go("/react/users"), style: "margin-top:16px" }, () => "Open React users")] }), h(ElCard, { header: "Cross-app selection", style: "margin-top:16px" }, { default: () => selected.value ? h("p", [h(ElTag, { type: "success" }, () => selected.value!.status), ` ${selected.value.id} · ${selected.value.customer}`]) : h("p", "Select an user in the React project to synchronize it here.") }), h(ElTable, { data: [{ metric: "Average user", value: "$1,460" }, { metric: "Completion rate", value: "33%" }], stripe: true, style: "margin-top:16px" }, () => [h(ElTableColumn, { prop: "metric", label: "Metric" }), h(ElTableColumn, { prop: "value", label: "Value" })])]); } });
      app = createApp(BusinessUI); app.mount(context.target); context.cleanup.add(() => { app?.unmount(); app = undefined; });
    },
    unmount() { app?.unmount(); app = undefined; }
  };
})();
