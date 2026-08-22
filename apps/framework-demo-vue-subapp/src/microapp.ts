import { createApp, defineComponent, h, onMounted, onUnmounted, ref, type App as VueApp } from "vue";
import type { HostBridge, MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";

const OperationsApp = defineComponent({
  name: "FrameworkDemoOperations",
  props: {
    bridge: { type: Object as () => HostBridge, required: true }
  },
  setup(props) {
    const selectedUser = ref(props.bridge.state?.read<string>("demo", "selectedUser") ?? "None");
    const route = ref(props.bridge.route?.current().path ?? "Unavailable");
    let stopEvent: (() => void) | undefined;
    let stopRoute: (() => void) | undefined;

    onMounted(() => {
      stopEvent = props.bridge.events?.subscribe("demo.user.selected", (payload) => {
        const userId = (payload as { userId?: string }).userId;
        if (!userId) return;
        selectedUser.value = userId;
        void props.bridge.notification?.show(`Operations received ${userId}`);
        props.bridge.telemetry?.emit("demo.operations.user.received", { userId });
      });
      stopRoute = props.bridge.route?.subscribe((next) => { route.value = next.path; });
    });

    onUnmounted(() => { stopEvent?.(); stopRoute?.(); });

    return () => h("section", { class: "demo-card", "data-testid": "operations-app" }, [
      h("style", ".demo-card{max-width:760px;margin:0 auto;padding:28px;buser-radius:18px;background:#fff;box-shadow:0 18px 60px rgba(31,45,61,.12);font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#172033}.eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:12px;font-weight:700;color:#009879}.muted{color:#657188}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.metrics article,.facts div{display:grid;gap:6px;padding:16px;buser-radius:12px;background:#f1fbf8}.metrics span,.facts dt{font-size:12px;color:#657188}.metrics strong{font-size:22px}.facts dd{margin:4px 0 0;font-weight:700}.actions{margin-top:20px}.actions button{padding:10px 14px;buser:0;buser-radius:10px;background:#172033;color:#fff;cursor:pointer}@media(max-width:700px){.metrics{grid-template-columns:1fr}}"),
      h("p", { class: "eyebrow" }, "Vue MicroApp"),
      h("h2", "Operations Dashboard"),
      h("p", { class: "muted" }, "Receives events and shared state through Camille HostBridge."),
      h("div", { class: "metrics" }, [
        h("article", [h("span", "Selected user"), h("strong", { "data-testid": "operations-user" }, selectedUser.value)]),
        h("article", [h("span", "Open tasks"), h("strong", "7")]),
        h("article", [h("span", "Service health"), h("strong", "Healthy")])
      ]),
      h("dl", { class: "facts" }, [h("div", [h("dt", "Embedded route"), h("dd", route.value)])]),
      h("div", { class: "actions" }, [h("button", { type: "button", onClick: () => props.bridge.navigation?.go("/demo/users") }, "Back to Users")])
    ]);
  }
});

let app: VueApp | undefined;
let context: MicroAppMountContext | undefined;

export const vueOperationsMicroApp: MicroAppModule = {
  bootstrap() {
    console.info("[framework-demo:vue] bootstrap");
  },
  mount(nextContext) {
    context = nextContext;
    app = createApp(OperationsApp, { bridge: nextContext.bridge });
    app.mount(nextContext.target);
    nextContext.cleanup.add(() => {
      app?.unmount();
      app = undefined;
      context = undefined;
    });
  },
  activate() {
    context?.bridge.telemetry?.emit("demo.vue.activate");
  },
  deactivate() {
    context?.bridge.telemetry?.emit("demo.vue.deactivate");
  },
  suspend() {
    context?.target.setAttribute("data-suspended", "true");
  },
  resume() {
    context?.target.removeAttribute("data-suspended");
  },
  unmount() {
    app?.unmount();
    app = undefined;
    context = undefined;
  }
};

export default vueOperationsMicroApp;
