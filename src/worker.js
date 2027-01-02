import { DurableObject } from "cloudflare:workers";
export { default } from "./index.js";

// Keep the deployed namespace intact. The restored site never calls it.
export class DailyIntro extends DurableObject {}
