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
      return <div className="empty"><p>{this.props.label ?? "This section"} could not be shown right now. Reload the page to try again.</p></div>;
    }
    return this.props.children;
  }
}
