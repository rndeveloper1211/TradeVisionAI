import { crc32, inflateRawSync } from "node:zlib";

export type LotArchive = { rows: number; lots: Map<string, number> };
export type LotLoader = (expiry: string) => Promise<LotArchive>;
export function archivePath(expiry: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry))
    throw Error("Invalid NSE trade date");
  return (
    "/content/fo/BhavCopy_NSE_FO_0_0_0_" +
    expiry.replaceAll("-", "") +
    "_F_0000.csv.zip"
  );
}

// Read only the single deflated CSV in the official daily archive, in memory.
export function archiveCsv(zip: Buffer, expiry: string) {
  const fail = () => {
    throw Error("Invalid NSE bhavcopy ZIP");
  };
  const expected = archivePath(expiry).split("/").at(-1)!.slice(0, -4);
  const end = zip.length - 22;
  if (
    end < 30 ||
    zip.readUInt32LE(0) !== 0x04034b50 ||
    zip.readUInt16LE(6) !== 0 ||
    zip.readUInt16LE(8) !== 8 ||
    zip.readUInt32LE(end) !== 0x06054b50 ||
    zip.readUInt16LE(end + 10) !== 1
  )
    fail();
  const nameEnd = 30 + zip.readUInt16LE(26);
  const offset = nameEnd + zip.readUInt16LE(28);
  const limit = offset + zip.readUInt32LE(18);
  if (
    zip.toString("utf8", 30, nameEnd) !== expected ||
    limit !== zip.readUInt32LE(end + 16) ||
    limit >= end
  )
    fail();
  const csv = inflateRawSync(zip.subarray(offset, limit), {
    maxOutputLength: 32 * 1024 * 1024,
  });
  if (
    csv.length !== zip.readUInt32LE(22) ||
    crc32(csv) !== zip.readUInt32LE(14)
  )
    fail();
  return csv.toString("utf8");
}

export function parseNiftyLots(csv: string, expiry: string): LotArchive {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const fields = header!.split(",");
  const columns = [
    "TradDt",
    "BizDt",
    "Sgmt",
    "Src",
    "FinInstrmTp",
    "TckrSymb",
    "XpryDt",
    "FininstrmActlXpryDt",
    "StrkPric",
    "OptnTp",
    "NewBrdLotQty",
  ].map((name) => {
    const i = fields.indexOf(name);
    if (i < 0 || fields.lastIndexOf(name) !== i)
      throw Error("Invalid NSE bhavcopy header");
    return i;
  });
  const lots = new Map<string, number>();
  for (const line of lines) {
    if (!line.includes(",NIFTY,")) continue;
    const data = line.split(",");
    const [
      trade,
      biz,
      segment,
      src,
      type,
      symbol,
      exp,
      actual,
      strike,
      side,
      lot,
    ] = columns.map((i) => data[i]);
    if (symbol !== "NIFTY" || type !== "IDO" || exp !== expiry) continue;
    if (
      data.length !== fields.length ||
      trade !== expiry ||
      biz !== expiry ||
      segment !== "FO" ||
      src !== "NSE" ||
      actual !== expiry ||
      !strike ||
      !/^\d+(?:\.0+)?$/.test(strike) ||
      Number(strike) <= 0 ||
      (side !== "CE" && side !== "PE") ||
      !lot ||
      !/^\d+$/.test(lot) ||
      Number(lot) <= 0 ||
      Number(lot) > 100000
    )
      throw Error("Invalid NSE option metadata");
    const key = Number(strike) + side;
    if (lots.has(key)) throw Error("Duplicate NSE option identity");
    lots.set(key, Number(lot));
  }
  if (!lots.size) throw Error("No verified NIFTY lot records for expiry");
  return { rows: lines.length, lots };
}

// Public exchange metadata only. No broker request headers, IDs or prices.
export async function loadNiftyLots(
  expiry: string,
  observe?: (status: number) => void,
): Promise<LotArchive> {
  const result = await fetch(
    "https://nsearchives.nseindia.com" + archivePath(expiry),
    {
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
    },
  );
  observe?.(result.status);
  if (!result.ok || !result.body) throw Error("NSE archive unavailable");
  const reader = result.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8 * 1024 * 1024) {
      await reader.cancel();
      throw Error("NSE archive too large");
    }
    chunks.push(Buffer.from(value));
  }
  return parseNiftyLots(archiveCsv(Buffer.concat(chunks), expiry), expiry);
}
