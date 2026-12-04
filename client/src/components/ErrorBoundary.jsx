import { Component } from 'react';
import { useLocation } from 'react-router-dom';

const isChunkError = (e) => /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(String(e?.message || e));
/** reload once when a page file could not be loaded (a new version was deployed while the tab was open); never loop */
export function reloadOnce() {
  try { if (sessionStorage.getItem('chunk-reloaded') === location.pathname) return false; sessionStorage.setItem('chunk-reloaded', location.pathname); } catch { return false; }
  location.reload(); return true;
}

class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error(error); if (isChunkError(error)) reloadOnce(); }
  componentDidUpdate(prev) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="grid min-h-[50vh] place-items-center p-6 text-center">
        <div className="max-w-sm">
          <p className="font-display text-xl font-bold">This page did not load</p>
          <p className="mt-2 text-sm text-muted-foreground">Something went wrong while opening it. This usually fixes itself with a reload.</p>
          <button type="button" onClick={() => location.reload()} className="mt-5 inline-flex h-10 cursor-pointer items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Reload the page</button>
        </div>
      </div>
    );
  }
}

/** keeps a crashed or half-loaded page from leaving a blank white screen; leaving the page clears the error */
export default function ErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
