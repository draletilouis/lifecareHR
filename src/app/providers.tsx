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

// Lifecare teal, built as a Fluent brand ramp (80 is the primary colour).
const lifecare: BrandVariants = {
  10: "#020707",
  20: "#062022",
  30: "#08333A",
  40: "#0A434B",
  50: "#0B545E",
  60: "#0C6570",
  70: "#0D7079",
  80: "#0E7C86",
  90: "#2B8C95",
  100: "#469CA4",
  110: "#5FACB3",
  120: "#78BBC1",
  130: "#92CACF",
  140: "#ACD8DC",
  150: "#C6E6E9",
  160: "#E1F3F4",
};

const theme = { ...createLightTheme(lifecare), fontFamilyBase: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif" };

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
