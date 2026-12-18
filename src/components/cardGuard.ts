import { useEffect } from "react";

export function canLeaveCard() {
  return window.dispatchEvent(new Event("lifecare:leave", { cancelable: true }));
}

export function useCardGuard(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    function warn(e: Event) {
      if (!window.confirm("Some changes have not been saved. Leave this card anyway?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    function link(e: MouseEvent) {
      if (!e.ctrlKey && !e.metaKey && e.target instanceof Element && e.target.closest("a[href]:not([href^='/api/'])")) warn(e);
    }
    function unload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    // Same-document browser Back and Forward do not emit beforeunload.
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    function traverse(event: Event) {
      if (event.cancelable && "navigationType" in event && event.navigationType === "traverse") warn(event);
    }
    navigation?.addEventListener("navigate", traverse);
    window.addEventListener("lifecare:leave", warn);
    document.addEventListener("click", link, true);
    window.addEventListener("beforeunload", unload);
    return () => {
      navigation?.removeEventListener("navigate", traverse);
      window.removeEventListener("lifecare:leave", warn);
      document.removeEventListener("click", link, true);
      window.removeEventListener("beforeunload", unload);
    };
  }, [unsaved]);
}
