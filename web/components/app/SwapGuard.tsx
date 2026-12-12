"use client";
import { CHECK_LABELS, CHECK_ORDER, shortAmount, type GuardCheck, type GuardRecheck, type GuardResult } from "parity-sdk";

const STATUS_WORD: Record<GuardCheck["status"] | "idle", string> = { pass: "Passed", note: "Note", fail: "Failed", wait: "Waiting", idle: "Not checked yet" };

function Mark({ s }: { s: GuardCheck["status"] | "idle" }) {
  return (
    <i className="g-mark" data-s={s} role="img" aria-label={STATUS_WORD[s]}>
      <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {s === "pass" ? <path d="M2.5 7.4l3 3 6-6.6" /> : s === "fail" ? <path d="M3.2 3.2l7.6 7.6M10.8 3.2l-7.6 7.6" /> : s === "note" ? <path d="M7 3v5M7 10.9v.1" /> : <path d="M3.5 7h7" />}
      </svg>
    </i>
  );
}

/** The swap guard's check list. With no result yet it lists what will be checked. */
export function GuardChecks({ guard, busy }: { guard: GuardResult | null; busy?: boolean }) {
  const rows: (GuardCheck | { id: GuardCheck["id"]; label: string; status: "idle"; detail: string })[] = guard ? guard.checks : CHECK_ORDER.map((id) => ({ id, label: CHECK_LABELS[id], status: "idle" as const, detail: "" }));
  return (
    <ul className={`g-list${busy ? " busy" : ""}`} data-guard={guard ? (guard.ok ? "ok" : "stop") : "idle"} aria-label="Swap guard checks">
      {rows.map((c) => (
        <li key={c.id} data-check={c.id} data-s={c.status}>
          <Mark s={c.status} />
          <b>{c.label}</b>
          {c.detail ? <span>{c.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** The simulation of the exact transaction and the fault fee shield, under the check list. */
export function GuardOutcome({ guard, buy }: { guard: GuardResult; buy: string }) {
  const sim = guard.simulation;
  return (
    <div className="g-out">
      <div className="g-row" data-s={sim ? (sim.ok ? "pass" : "fail") : "wait"}>
        <Mark s={sim ? (sim.ok ? "pass" : "fail") : "wait"} />
        <b>Simulation</b>
        <span>
          {!sim ? "Connect a wallet and the exact transaction is simulated from your address before it opens."
            : !sim.ok ? `${sim.reason} Your wallet will not open for this swap.`
            : sim.amountOut === null ? "The swap passes a dry run from your address. This node cannot report the exact amount."
            : <>The exact transaction{sim.approvalsFirst ? ", with its approvals first," : ""} run from your address{sim.block ? ` on block ${sim.block.toLocaleString("en-US")}` : ""}: you get <em className="num">{shortAmount(sim.amountOutText ?? "", 8)} {buy}</em>.</>}
        </span>
      </div>
      <div className="g-row" data-s={guard.shield.applies ? "pass" : "wait"}>
        <Mark s={guard.shield.applies ? "pass" : "wait"} />
        <b>Fault fee shield</b>
        <span>{guard.shield.text}</span>
      </div>
    </div>
  );
}

/** What the guard sees while the wallet is open. */
export function GuardWatch({ watch, buy }: { watch: GuardRecheck | null; buy: string }) {
  if (!watch) return <p className="g-watch" role="status"><i aria-hidden="true"></i>Watching the chain while your wallet is open. The swap is simulated again every second on the newest block.</p>;
  if (watch.warning) return <p className="g-warn" role="alert" data-watch={watch.warning.kind}>{watch.warning.text}</p>;
  return (
    <p className="g-watch" role="status" data-watch="clear">
      <i aria-hidden="true"></i>
      Watching{watch.block ? ` block ${watch.block.toLocaleString("en-US")}` : ""}. The swap still goes through{watch.simulation.amountOutText ? <>, for <span className="num">{shortAmount(watch.simulation.amountOutText, 8)} {buy}</span></> : ""}{watch.feePips !== null ? ` at a ${(watch.feePips / 10_000).toFixed(2)}% fee` : ""}.
    </p>
  );
}
