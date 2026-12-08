"use client";
import { Component, type ReactNode } from "react";

/** Wraps every section that renders chain or engine data, so one failing section never takes the page down. */
export class Boundary extends Component<{ children: ReactNode; label?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <div className="empty" role="alert">
          <span className="empty-k mono">Not shown</span>
          <div>
            <b>{this.props.label ?? "This section"} could not be shown</b>
            <p>Something went wrong while drawing it. The rest of the page is unaffected.</p>
            <div className="empty-a"><button className="btn btn-g btn-s" onClick={() => window.location.reload()}>Reload the page</button></div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
