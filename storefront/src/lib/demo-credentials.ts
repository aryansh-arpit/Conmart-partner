/** Public demo hints stay off unless a non-production process opts in. */
export function showDemoCredentials(): boolean {
  return process.env.SHOW_DEMO_CREDENTIALS === "1" && process.env.NODE_ENV !== "production";
}
