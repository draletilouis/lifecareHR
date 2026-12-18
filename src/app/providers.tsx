"use client";
import { useRef, useState } from "react";
import { useServerInsertedHTML } from "next/navigation";
import {
  createDOMRenderer,
  createLightTheme,
  FluentProvider,
  RendererProvider,
  renderToStyleElements,
  SSRProvider,
  Toaster,
  type BrandVariants,
} from "@fluentui/react-components";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// Lefori Blue (#1A3862, brand manual), built as a Fluent brand ramp (80 is the primary colour).
const lefori: BrandVariants = {
  10: "#03070D",
  20: "#050B14",
  30: "#091525",
  40: "#0D1E35",
  50: "#122745",
  60: "#152E51",
  70: "#17325A",
  80: "#1A3862",
  90: "#1F4170",
  100: "#254C83",
  110: "#2D5895",
  120: "#3867A8",
  130: "#4778BD",
  140: "#81A2CF",
  150: "#C0D2ED",
  160: "#E2EBF9",
};

const theme = { ...createLightTheme(lefori), fontFamilyBase: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif" };

export const TOASTER_ID = "app-toaster";

export function Providers({ children }: { children: React.ReactNode }) {
  const [renderer] = useState(() => createDOMRenderer());
  const flushed = useRef(false);
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true } } }),
  );

  useServerInsertedHTML(() => {
    if (flushed.current) return null;
    flushed.current = true;
    return <>{renderToStyleElements(renderer)}</>;
  });

  return (
    <RendererProvider renderer={renderer}>
      <SSRProvider>
        <FluentProvider theme={theme} style={{ height: "100%" }}>
          <QueryClientProvider client={queryClient}>
            {children}
            <Toaster toasterId={TOASTER_ID} position="bottom-end" />
          </QueryClientProvider>
        </FluentProvider>
      </SSRProvider>
    </RendererProvider>
  );
}
