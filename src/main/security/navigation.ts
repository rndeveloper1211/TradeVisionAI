import { captureRoute } from "../capture/adapters";
import { fixture, fixtureDetail } from "../../shared/constants/catalog";
export function safeURL(input: string, allowFixture = false): string {
  const value = input.trim();
  if (allowFixture && (value === fixture || value === fixtureDetail))
    return value;
  if (!value || /[\s\\]/.test(value))
    throw Error("Enter a valid HTTPS address.");
  const parsed = new URL(
    /^[\w+.-]+:\/\//.test(value) ? value : `https://${value}`,
  );
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    !parsed.hostname.includes(".")
  )
    throw Error(
      "Only HTTPS website addresses without embedded credentials are allowed.",
    );
  return parsed.href;
}
export function allowsNavigation(url: string, permitFixture: boolean) {
  try {
    return (
      safeURL(url, permitFixture) === url ||
      new URL(safeURL(url, permitFixture)).href === new URL(url).href
    );
  } catch {
    return false;
  }
}
export function displayURL(input: string) {
  const url = new URL(input);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  return url.href;
}
export function chartRoute(url: string) {
  const route = captureRoute(url);
  return "adapter" in route ? route.adapter.id : null;
}
export function flashLocalFrame(
  parent: string,
  address: string,
  main: boolean,
) {
  if (main) return false;
  const route = captureRoute(parent);
  if (!("adapter" in route) || route.adapter.id !== "ind-flash") return false;
  return (
    address === "about:blank" ||
    /^blob:https:\/\/www\.indmoney\.com\/[a-f0-9-]{36}$/i.test(address)
  );
}
