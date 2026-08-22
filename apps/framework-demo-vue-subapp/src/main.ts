import { createApp, h } from "vue";

createApp({
  render: () => h("main", { style: "max-width:760px;margin:40px auto;padding:28px;font-family:Inter,system-ui;background:#fff;buser-radius:18px;box-shadow:0 18px 60px rgba(31,45,61,.12)" }, [
    h("p", { style: "text-transform:uppercase;letter-spacing:.12em;font-size:12px;font-weight:700;color:#009879" }, "Standalone mode"),
    h("h1", "Camille Vue Operations"),
    h("p", "This entry is for framework-local development. Camille uses the exported MicroAppModule from ./integrated.")
  ])
}).mount("#app");
