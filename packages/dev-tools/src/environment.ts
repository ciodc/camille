const placeholder = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export const resolveDevelopmentEnvironment = (
  aliases: Record<string, string>,
  generic: Record<string, string>,
  inherited: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv => {
  const environment: NodeJS.ProcessEnv = { ...inherited, ...generic };
  for (const [name, value] of Object.entries(aliases)) {
    environment[name] = value.replace(placeholder, (_match, variable: string) => environment[variable] ?? "");
  }
  return environment;
};
