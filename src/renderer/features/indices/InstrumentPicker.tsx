import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import {
  findIndexInstruments,
  prefix,
  type Config,
  type Index,
  type IndexMasterRow,
  type Options,
} from "../../../shared/indices";
import type { Send } from "../../services/desktop";

export function InstrumentPicker({
  config,
  current,
  dirty,
  open,
  connected,
  send,
  select,
}: {
  config: Config;
  current: Index;
  dirty: boolean;
  open: boolean;
  connected: boolean;
  send: Send;
  select: (index: Index, patch: Partial<Options>) => void;
}) {
  const [query, search] = useState("");
  const [master, setMaster] = useState<IndexMasterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [issue, setIssue] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setMaster([]);
    setIssue("");
    if (!open || !connected) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void send({ type: "indexInstruments" })
      .then((result) => {
        if (!active) return;
        if (result.ok && result.indexInstruments)
          setMaster(result.indexInstruments);
        else
          setIssue(result.ok ? "Instrument master unavailable." : result.error);
      })
      .catch(() => {
        if (active) setIssue("Unable to load INDstocks instrument master.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, connected, reload, send]);

  const rows = findIndexInstruments(config, connected ? master : [], query);
  const blocked = (index: Index) => dirty && current !== index;
  return (
    <section className="ix-instrument-picker" aria-label="Find instrument IDs">
      <div className="ix-line">
        <label>
          Search instrument
          <input
            type="search"
            placeholder="Name or ID"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        </label>
        <Button
          disabled={!connected || loading}
          onClick={() => setReload((n) => n + 1)}
        >
          {loading ? "Loading history IDs…" : "Load history IDs"}
        </Button>
        {!connected && <span>Connect INDstocks to load the master.</span>}
        {issue && (
          <span role="alert" className="error">
            {issue}
          </span>
        )}
      </div>
      <div className="ix-scroll">
        <table aria-label="Instrument ID choices">
          <thead>
            <tr>
              <th>Index</th>
              <th>History · REST master</th>
              <th>WebSocket · saved ID</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ index, rest, stream }) => (
              <tr key={index}>
                <td>
                  <Button
                    size="small"
                    disabled={blocked(index)}
                    onClick={() => select(index, {})}
                  >
                    {index}
                  </Button>
                </td>
                <td>
                  {rest ? (
                    <Button
                      size="small"
                      disabled={blocked(index) || loading}
                      onClick={() => select(index, { rest })}
                    >
                      {prefix(index)}_{rest}
                    </Button>
                  ) : (
                    <span>{loading ? "Loading…" : "Not available"}</span>
                  )}
                </td>
                <td>
                  {stream ? (
                    <Button
                      size="small"
                      disabled={blocked(index)}
                      onClick={() => select(index, { stream })}
                    >
                      {prefix(index)}:{stream}
                    </Button>
                  ) : (
                    <span>
                      {config.byIndex[index].stream
                        ? "Invalid or duplicate ID"
                        : "Not configured"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={3}>No instruments match your search.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p>
        Choose an ID, then save its index. The provider does not publish a
        separate WebSocket index master in its API docs. Saved stream IDs are
        user-configured, not broker-verified by this list; enter a
        broker-confirmed ID above if missing.
      </p>
    </section>
  );
}
