import { Component, type ReactNode } from "react";
import { isChunkFailure, recoverChunk } from "./chunkRecovery";

export class ChunkBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError(error: unknown) {
    if (!isChunkFailure(error)) throw error;
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    recoverChunk(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main role="alert">
      <p>This page couldn’t load. Check your connection and try again.</p>
      <button onClick={() => location.reload()}>Reload page</button>
    </main>;
  }
}
