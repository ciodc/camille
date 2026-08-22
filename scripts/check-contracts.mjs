import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve("apps/examples"); const issues = []; const publishers = new Map(); const subscribers = new Map();
for (const entry of (await readdir(root, { withFileTypes: true })).filter((item) => item.isDirectory())) {
  const manifest = JSON.parse(await readFile(resolve(root, entry.name, "integrated-manifest.json"), "utf8"));
  for (const event of manifest.events?.publish ?? []) publishers.set(`${event.topic}@${event.version ?? "1.0"}`, JSON.stringify(event.payloadSchema));
  for (const event of manifest.events?.subscribe ?? []) subscribers.set(`${event.topic}@${event.version ?? "1.0"}`, JSON.stringify(event.payloadSchema));
  const capabilityNames = new Set(manifest.capabilities.map((item) => item.name));
  if (manifest.events?.publish?.length && !capabilityNames.has("events.publish")) issues.push(`${manifest.id}: publish events require events.publish`);
  if (manifest.events?.subscribe?.length && !capabilityNames.has("events.subscribe")) issues.push(`${manifest.id}: subscribe events require events.subscribe`);
  if (manifest.state?.read?.length && !capabilityNames.has("state.read")) issues.push(`${manifest.id}: state.read namespaces require state.read`);
  if (manifest.state?.write?.length && !capabilityNames.has("state.write")) issues.push(`${manifest.id}: state.write namespaces require state.write`);
}
for (const [topic, schema] of subscribers) { if (!publishers.has(topic)) issues.push(`${topic}: subscriber has no publisher`); else if (publishers.get(topic) !== schema) issues.push(`${topic}: publisher/subscriber payload schemas differ`); }
if (issues.length) { for (const issue of issues) console.error(`✗ ${issue}`); process.exitCode = 1; } else console.log(`✓ integrated manifest contracts (${publishers.size} published topics)`);
