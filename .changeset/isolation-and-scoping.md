---
"@camille/platform-services": major
"@camille/event-bus": minor
"@camille/host-config": minor
---

Durable storage is now scoped by subject and tenant. `PlatformServiceOptions.subjectId` is required:
a key scoped only by application is shared by every user of the browser and survives sign-out, which
made the storage capability unsafe the moment it became durable. Adds `storage.clear()` for sign-out
and `browserKeyValueStore` for adapting `localStorage`.

The event bus isolates subscribers: one listener throwing no longer stops delivery to the rest or
surfaces in the publisher, and a publish cycle raises `EventCycleError` at a bounded depth instead of
overflowing the stack.
