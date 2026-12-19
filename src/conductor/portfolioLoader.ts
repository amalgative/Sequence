import type { PortfolioProjectInput } from "../engine/portfolio";
import { deserialize } from "../io/amsq";

/**
 * Decode an `.amsq` / `.amseq` / JSON project file into sheets for Studio Portfolio
 * aggregation. Lives in `conductor/` so `ui/` stays decoupled from `io/` (`plan.md` §5).
 */
export async function parsePortfolioProjectBytes(
  name: string,
  bytes: Uint8Array,
): Promise<PortfolioProjectInput | null> {
  try {
    const head = new TextDecoder().decode(bytes.subarray(0, 16));
    let jsonText: string;
    if (head.startsWith("SQLite format 3")) {
      const [{ default: initSqlJs }, { readAmsqSqlite }] = await Promise.all([
        import("sql.js"),
        import("../io/amsqSqlite"),
      ]);
      const SQL = await initSqlJs();
      jsonText = readAmsqSqlite(SQL, bytes);
    } else {
      jsonText = new TextDecoder().decode(bytes);
    }
    const parsed = deserialize(jsonText);
    const sheets = Array.isArray(parsed) ? parsed : [parsed];
    return { fileName: name, sheets };
  } catch {
    return null;
  }
}
