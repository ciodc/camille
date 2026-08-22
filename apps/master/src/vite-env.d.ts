/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Same-origin session endpoint that issues the subject and its permissions. */
  readonly VITE_IDENTITY_ENDPOINT?: string;
  /** Comma-separated origins this host permits, intersected with each manifest's declaration. */
  readonly VITE_ALLOWED_ORIGINS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
