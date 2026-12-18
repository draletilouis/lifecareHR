import { useEffect, useState } from "react";

export function usePanes(filtered = false) {
  const [compact, setCompact] = useState(true);
  const [details, setDetails] = useState(false);
  const [filters, setFilters] = useState(false);
  useEffect(() => {
    const screen = matchMedia("(max-width: 1100px)");
    function resize() {
      setCompact(screen.matches);
      setDetails(!screen.matches);
      setFilters(!screen.matches && filtered);
    }
    resize();
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, [filtered]);
  useEffect(() => {
    if (!compact || !(details || filters)) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setDetails(false);
        setFilters(false);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [compact, details, filters]);
  return {
    compact, showFactBox: details, showFilters: filters,
    setShowFactBox(next: boolean) {
      if (compact && next) setFilters(false);
      setDetails(next);
    },
    setShowFilters(next: boolean) {
      if (compact && next) setDetails(false);
      setFilters(next);
    },
  };
}
