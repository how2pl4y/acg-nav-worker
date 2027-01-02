import { DurableObject } from "cloudflare:workers";
import { introDay, changeLinks } from "./index.js";
export { default } from "./index.js";

// One object per verified account. The single conditional write also covers
// simultaneous visits from different devices and Cloudflare locations.
export class DailyIntro extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS intro (id INTEGER PRIMARY KEY, day INTEGER NOT NULL)");
  }

  initCards() {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS cards (id INTEGER PRIMARY KEY, official INTEGER DEFAULT 1, custom INTEGER DEFAULT 0, links TEXT DEFAULT '[]')");
  }

  cards() {
    this.initCards();
    const [row] = this.ctx.storage.sql.exec("SELECT * FROM cards WHERE id = 1").toArray();
    return row ? { official: !!row.official, custom: !!row.custom, links: JSON.parse(row.links) }
      : { official: true, custom: false, links: [] };
  }

  setDisplay(official, custom) {
    this.initCards();
    this.ctx.storage.sql.exec(
      "INSERT INTO cards(id, official, custom) VALUES(1, ?, ?) ON CONFLICT(id) DO UPDATE SET official=excluded.official, custom=excluded.custom",
      Number(official), Number(custom));
  }

  editLinks(method, body) {
    const { links, data, status } = changeLinks(this.cards().links, method, body);
    if (links) {
      const encoded = JSON.stringify(links);
      if (new TextEncoder().encode(encoded).length > 1000000) {
        return { data: { error: "自定义卡片容量已满，请精简内容" }, status: 413 };
      }
      this.ctx.storage.sql.exec(
        "INSERT INTO cards(id, links) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET links=excluded.links", encoded);
    }
    return { data, status };
  }

  claim() {
    return this.ctx.storage.sql.exec(
      "INSERT INTO intro VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET day = excluded.day WHERE intro.day < excluded.day",
      introDay(Date.now()),
    ).rowsWritten > 0;
  }
}
