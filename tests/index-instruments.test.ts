import { afterEach, expect, it, vi } from "vitest";
import { OptionService } from "../src/main/indices/chain";
import { IndexScanner } from "../src/main/indices/scanner";
import { defaults, findIndexInstruments } from "../src/shared/indices";
import { commandSchema } from "../src/shared/schemas/ipc";

const token = "offline-test-token";
const now = Date.parse("2026-12-18T16:00:00+05:30") / 1000;
const csv = [
  "EXCH,SEGMENT,SECURITY_ID",
  "NSE,NIFTY 50,40000001",
  "NSE,NIFTY BANK,40000002",
  "NSE,BANKNIFTY,40000003", // Ambiguous: must not be offered.
  "NSE,NIFTY FIN SERVICE,40000004",
  "NSE,NIFTY IT,40000004", // Conflicting ID: must not be offered.
  "BSE,SENSEX,40000001", // Same numeric ID in a different exchange is valid.
  "BSE,BANKEX,not-an-id",
].join("\n");
const master = [
  { index: "NIFTY 50" as const, rest: "40000001" },
  { index: "SENSEX" as const, rest: "40000001" },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("lists only uniquely verified supported index REST IDs and shares the existing master cache", async () => {
  const request = vi.fn(async (url: URL, init?: RequestInit) => {
    expect(url.href).toBe(
      "https://api.indstocks.com/market/instruments?source=index",
    );
    expect(init?.headers).toEqual({ Authorization: token });
    return new Response(csv);
  });
  const service = new OptionService(request as typeof fetch);
  const [rows, id] = await Promise.all([
    service.indexHistoryIds(token, now),
    service.indexHistoryId(token, "NIFTY 50", now),
  ]);
  expect(id).toBe("40000001");
  expect(rows).toEqual(master);
  expect(await service.indexHistoryIds(token, now + 60)).toEqual(master);
  expect(request).toHaveBeenCalledTimes(1);
});

it("searches names and codes without inventing stream mappings or offering duplicate IDs", () => {
  const config = structuredClone(defaults);
  config.byIndex["NIFTY 50"].stream = "1234";
  config.byIndex.SENSEX.stream = "1234";
  config.byIndex["BANK NIFTY"].stream = "2345";
  config.byIndex.FINNIFTY.stream = "2345";
  config.byIndex.BANKEX.stream = "0";
  expect(findIndexInstruments(config, master, " nidx:1234 ")).toEqual([
    { index: "NIFTY 50", rest: "40000001", stream: "1234" },
  ]);
  expect(findIndexInstruments(config, master, "bidx_40000001")).toEqual([
    { index: "SENSEX", rest: "40000001", stream: "1234" },
  ]);
  expect(findIndexInstruments(config, master, "banknifty")).toEqual([
    { index: "BANK NIFTY", rest: undefined, stream: undefined },
  ]);
  expect(findIndexInstruments(config, master, "2345")).toEqual([]);
  expect(
    findIndexInstruments(config, master, "bankex")[0]?.stream,
  ).toBeUndefined();
  expect(
    findIndexInstruments(defaults, master, "NIFTY 50")[0]?.stream,
  ).toBeUndefined();
  expect(findIndexInstruments(defaults, master, "NIDX:26000")).toEqual([]);
});

it("uses a read-only authenticated IPC lookup and discards a response after disconnect", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now * 1000);
  let finish!: (response: Response) => void;
  const request = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal("fetch", request);
  const config = structuredClone(defaults);
  const save = vi.fn(async () => {});
  const notify = vi.fn();
  const scanner = new IndexScanner(config, notify, save);
  expect(commandSchema.safeParse({ type: "indexInstruments" }).success).toBe(
    true,
  );
  expect(
    commandSchema.safeParse({ type: "indexInstruments", token }).success,
  ).toBe(false);
  await expect(scanner.instrumentList(now)).rejects.toThrow(
    /Connect INDstocks/,
  );
  expect(request).not.toHaveBeenCalled();
  await scanner.command({ type: "indexConnect", token });
  const pending = scanner.instrumentList(now);
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  const rejected = expect(pending).rejects.toThrow(/Connection changed/);
  await scanner.command({ type: "indexAction", action: "disconnect" });
  finish(new Response(csv));
  await rejected;
  expect(scanner.snapshot().config).toEqual(config);
  expect(save).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  expect(scanner.snapshot().connected).toBe(false);
  scanner.dispose();
});
