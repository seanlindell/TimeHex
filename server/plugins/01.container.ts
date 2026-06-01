import { getContainer } from "#shared/injection/container";

export default defineNitroPlugin((nitroApp) => {
  const container = getContainer();

  // Attach to the Nitro app so it's available in event handlers
  nitroApp.hooks.hook("request", (event) => {
    event.context.container = container;
  });
});