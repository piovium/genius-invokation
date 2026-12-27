import type { JWTPayload } from "hono/utils/jwt/types";
import type { Services } from "./services/index";

declare module "hono" {
  interface ContextVariableMap extends Services {
    jwtPayload: JWTPayload | undefined;
  }
}
