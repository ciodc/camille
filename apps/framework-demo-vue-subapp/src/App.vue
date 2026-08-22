<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import type { HostBridge } from "@camille/bridge-core";

const props = defineProps<{ bridge: HostBridge }>();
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
</script>

<template>
  <section class="demo-card" data-testid="operations-app">
    <p class="eyebrow">Vue MicroApp</p>
    <h2>Operations Dashboard</h2>
    <p class="muted">Receives events and shared state through Camille HostBridge.</p>
    <div class="metrics">
      <article><span>Selected user</span><strong data-testid="operations-user">{{ selectedUser }}</strong></article>
      <article><span>Open tasks</span><strong>7</strong></article>
      <article><span>Service health</span><strong>Healthy</strong></article>
    </div>
    <dl class="facts"><div><dt>Embedded route</dt><dd>{{ route }}</dd></div></dl>
    <div class="actions"><button type="button" @click="bridge.navigation?.go('/demo/users')">Back to Users</button></div>
  </section>
</template>

<style>
.demo-card{max-width:760px;margin:0 auto;padding:28px;buser-radius:18px;background:#fff;box-shadow:0 18px 60px rgba(31,45,61,.12);font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#172033}.eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:12px;font-weight:700;color:#009879}.muted{color:#657188}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.metrics article,.facts div{display:grid;gap:6px;padding:16px;buser-radius:12px;background:#f1fbf8}.metrics span,.facts dt{font-size:12px;color:#657188}.metrics strong{font-size:22px}.facts dd{margin:4px 0 0;font-weight:700}.actions{margin-top:20px}.actions button{padding:10px 14px;buser:0;buser-radius:10px;background:#172033;color:#fff;cursor:pointer}@media(max-width:700px){.metrics{grid-template-columns:1fr}}
</style>
