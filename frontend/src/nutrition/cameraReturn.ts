import { checkpointTab } from "../lib/tabResume";

// A camera may deliver Android Back as a browser history traversal before
// the file input reports cancellation. Keep that traversal on the same URL.
let pending: { id: string; url: string; scroll?: ScrollRestoration } | undefined = history.state?.gpsCamera
  ? {id:history.state.gpsCamera,url:location.href} : undefined;

window.addEventListener("popstate", event => {
  if (!pending) return;
  const { id, url, scroll } = pending;
  pending = undefined;
  if (scroll) setTimeout(()=>{if(!pending)history.scrollRestoration=scroll},0);
  if (location.href === url && event.state?.gpsCamera !== id) {
    event.stopImmediatePropagation();
  }
}, { capture: true });

export function openCamera(input: HTMLInputElement) {
  if (!pending || history.state?.gpsCamera !== pending.id) {
    const id = crypto.randomUUID();
    try {
      checkpointTab();
      const scroll=history.scrollRestoration;
      history.scrollRestoration='manual';
      try {history.pushState({ ...history.state, gpsCamera: id }, "");}
      catch(error){history.scrollRestoration=scroll;throw error;}
      pending = { id, url: location.href, scroll };
      checkpointTab();
    } catch { /* The native picker still works without history access. */ }
  }
  input.click();
}

export function finishCamera() {
  if (pending && history.state?.gpsCamera === pending.id && location.href === pending.url) {
    history.back();
  }
}
