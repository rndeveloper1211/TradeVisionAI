import { validateHistory } from "../../../shared/research/validation";
self.onmessage = async ({ data }) => {
  try {
    const { file, settings, selected, options } = data;
    if (file.size > 64 * 1024 * 1024) throw Error("JSON exceeds 64 MiB");
    const raw = JSON.parse(await file.text());
    self.postMessage({
      result: validateHistory(
        raw,
        Math.floor(Date.now() / 1000),
        settings,
        selected,
        options,
      ),
    });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
