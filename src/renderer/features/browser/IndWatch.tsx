import { useEffect, useState } from "react";
import type { CandleFeed, Command } from "../../../shared/schemas/ipc";
import { Button } from "../../components/ui/button";
import type { Send } from "../../services/desktop";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
});
export function Candle({ bar }: { bar: CandleFeed["bars"][number] }) {
  const { time, open, high, low, close } = bar;
  return (
    <span className="closed-bar">
      {clock.format(time * 1000)} IST ·{" "}
      <strong>
        {close > open ? "▲ Bullish" : close < open ? "▼ Bearish" : "Doji"}
      </strong>{" "}
      · O {open} H {high} L {low} C {close}
    </span>
  );
}

type Query = Extract<Command, { type: "indCandles" }>;
export function IndWatch({ send, close }: { send: Send; close: () => void }) {
  const [query, start] = useState<Query>();
  const [result, update] = useState<CandleFeed>();
  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(q: Query) {
      const r = await send(q);
      if (cancelled) return;
      const feed =
        r.ok && r.indFeed
          ? r.indFeed
          : { feed: "Unable to check candles", bars: [], stop: true };
      update(feed);
      if (feed.stop) start(undefined);
      else timer = setTimeout(() => void poll(q), 10000);
    }
    void poll(query);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, send]);
  return (
    <div className="ind-watch">
      {query ? (
        <>
          <Button size="small" onClick={close}>
            Stop IND live
          </Button>
          <span role="status">
            {query.code} · {query.minutes}m · {result?.feed ?? "Checking"}
          </span>
          {result?.bars.map((bar) => <Candle bar={bar} key={bar.time} />)}
        </>
      ) : (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            update(undefined);
            start({
              type: "indCandles",
              code: String(fields.get("code")).toUpperCase(),
              minutes: Number(fields.get("minutes")) as Query["minutes"],
              token: String(fields.get("token")).trim(),
            });
            e.currentTarget.reset();
          }}
        >
          <Button size="small" onClick={close}>
            Close
          </Button>
          <Button
            size="small"
            onClick={() =>
              void send({
                type: "new",
                url: "https://indstocks.com/app/api-trading/access-tokens",
              })
            }
          >
            Get API token
          </Button>
          <input
            name="code"
            placeholder="NSE_3045"
            aria-label="INDstocks scrip code"
            pattern="([Nn][Ss][Ee]|[Bb][Ss][Ee])_[0-9]{1,12}"
            title="Scrip code such as NSE_3045"
            required
          />
          <select name="minutes" aria-label="Candle interval">
            {[1, 3, 5, 15].map((m) => (
              <option key={m} value={m}>
                {m}m
              </option>
            ))}
          </select>
          <input
            name="token"
            type="password"
            autoComplete="off"
            required
            maxLength={8192}
            placeholder="INDstocks API token"
            aria-label="INDstocks API token"
          />
          <Button type="submit" size="small" variant="primary">
            Start candles
          </Button>
          <span role="status">
            {result?.feed ?? "Token kept in memory only"}
          </span>
        </form>
      )}
    </div>
  );
}
