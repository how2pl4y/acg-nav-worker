import { DurableObject } from "cloudflare:workers";
import { introDay } from "./index.js";
export { default } from "./index.js";

// One object per verified account. The single conditional write also covers
// simultaneous visits from different devices and Cloudflare locations.
export class DailyIntro extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS intro (id INTEGER PRIMARY KEY, day INTEGER NOT NULL)");
  }

  claim() {
    return this.ctx.storage.sql.exec(
      "INSERT INTO intro VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET day = excluded.day WHERE intro.day < excluded.day",
      introDay(Date.now()),
    ).rowsWritten > 0;
  }
}
