// Plain EIP-1193 wallet access, no wallet SDK. Reads the injected provider at the moment of the tap, never during
// render, so the server's HTML never bakes in a guess about the visitor's device.
import { ADD_CHAIN_PARAMS, CHAIN_ID } from "parity-sdk";

export interface Eip1193 {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, fn: (...a: unknown[]) => void): void;
  removeListener?(event: string, fn: (...a: unknown[]) => void): void;
}

export const CHAIN_HEX = "0x" + CHAIN_ID.toString(16);

export function injected(): Eip1193 | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { ethereum?: Eip1193 }).ethereum ?? null) as Eip1193 | null;
}

/** A phone: a coarse pointer AND a phone user agent. Coarse alone would catch a touchscreen laptop. */
export function isPhone(): boolean {
  if (typeof window === "undefined") return false;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const ua = navigator.userAgent || "";
  return coarse && /Android|iPhone|iPod|Mobile|Windows Phone|webOS/i.test(ua);
}

/** The MetaMask app's in-app browser, opened on this exact page. */
export function metamaskDeepLink(loc: Location = window.location): string {
  return `https://metamask.app.link/dapp/${loc.host}${loc.pathname}${loc.search}${loc.hash}`;
}

export type ConnectResult = { kind: "connected"; address: `0x${string}`; chainOk: boolean } | { kind: "redirected" } | { kind: "error"; message: string };

/** Make sure the wallet is on Robinhood Chain, adding the network when the wallet does not know it. */
export async function ensureChain(p: Eip1193): Promise<boolean> {
  const id = (await p.request({ method: "eth_chainId" })) as string;
  if (id?.toLowerCase() === CHAIN_HEX) return true;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
    return true;
  } catch (e) {
    const code = (e as { code?: number; data?: { originalError?: { code?: number } } })?.code ?? (e as { data?: { originalError?: { code?: number } } })?.data?.originalError?.code;
    if (code === 4902 || /unrecognized|not added|unknown chain/i.test(String((e as Error)?.message))) {
      await p.request({ method: "wallet_addEthereumChain", params: [ADD_CHAIN_PARAMS] });
      return true;
    }
    return false;
  }
}

export async function connect(): Promise<ConnectResult> {
  const p = injected();
  if (!p) {
    if (isPhone()) {
      window.location.href = metamaskDeepLink();
      return { kind: "redirected" };
    }
    window.open("https://metamask.io/download/", "_blank", "noopener");
    return { kind: "redirected" };
  }
  try {
    const accounts = (await p.request({ method: "eth_requestAccounts" })) as string[];
    const address = accounts?.[0] as `0x${string}` | undefined;
    if (!address) return { kind: "error", message: "The wallet did not share an account." };
    const chainOk = await ensureChain(p).catch(() => false);
    return { kind: "connected", address, chainOk };
  } catch (e) {
    const code = (e as { code?: number })?.code;
    return { kind: "error", message: code === 4001 ? "The request was declined in the wallet." : "The wallet could not connect." };
  }
}
