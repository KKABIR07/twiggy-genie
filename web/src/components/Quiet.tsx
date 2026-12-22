"use client";

import { Component, type ReactNode } from "react";

/** Hides decoration that fails, such as a 3D model that will not load, and keeps the page. */
export class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
