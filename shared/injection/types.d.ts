import type { AwilixContainer } from "awilix";
import type { AppContainer } from "./container";

declare module "h3" {
  interface H3EventContext {
    container: AwilixContainer<AppContainer>;
  }
}